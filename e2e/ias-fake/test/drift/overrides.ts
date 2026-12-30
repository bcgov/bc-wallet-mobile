// Where the app's response type disagrees with what the fake sends, the fake's shape stands. Each
// disagreement is listed here and applied at validation time, so app-schemas.json stays pure generator output.

import { SNAPSHOT } from './snapshot.js'

export type Override = { type: string; field: string; reason: string } & (
  | {
      fix: 'optional'
      /** `conditionally`: sent for some personas, left out for others. `never`: the fake does not send it at all. */
      sent: 'conditionally' | 'never'
    }
  | { fix: 'type'; appDeclares: object; fakeSends: object }
)

const optional = (type: string, fields: string[], sent: 'conditionally' | 'never', reason: string): Override[] =>
  fields.map((field) => ({ type, field, fix: 'optional', sent, reason }))

const retyped = (type: string, fields: string[], appDeclares: object, fakeSends: object, reason: string): Override[] =>
  fields.map((field) => ({ type, field, fix: 'type', appDeclares, fakeSends, reason }))

const STRING = { type: 'string' }
const NUMBER = { type: 'number' }

const CARD_PROCESSES = [
  'IDIM L3 Remote BCSC Non-Photo Identity Verification',
  'IDIM L3 Remote Non-BCSC Identity Verification',
]

type AppEvidenceMetadata = {
  properties: { processes: { items: { properties: { process: object } } } }
}

const appMetadata = SNAPSHOT.schemas.EvidenceMetadataResponseData?.schema as unknown as AppEvidenceMetadata

const sentProcesses = (() => {
  const processes = structuredClone(appMetadata.properties.processes)
  processes.items.properties.process = { type: 'string', enum: CARD_PROCESSES }
  return processes
})()

export const OVERRIDES: Override[] = [
  ...optional(
    'ServerStatusResponseData',
    ['controlNumber'],
    'never',
    'the fake leaves it out: the app declares it and never reads it'
  ),
  ...optional(
    'ServerStatusResponseData',
    ['serverTimestamp'],
    'never',
    'not on the wire: the app adds it from the Date header'
  ),
  ...optional(
    'DeviceAuthorizationResponse',
    ['attestation_uri'],
    'never',
    'the fake leaves it out: the app never reads it'
  ),
  ...retyped(
    'DeviceAuthorizationResponse',
    ['video_service_hours'],
    STRING,
    { $ref: 'ServiceHours' },
    'the fake sends a ServiceHours object; the app never reads the field'
  ),
  ...retyped(
    'VideoSession',
    ['session_id'],
    STRING,
    NUMBER,
    'the fake sends a JSON number; the app only passes it back, in URLs and in the create-call body'
  ),
  ...retyped(
    'VideoCall',
    ['session_id', 'call_id'],
    STRING,
    NUMBER,
    'the fake sends JSON numbers; the app never reads them'
  ),
  ...optional('IdToken', ['given_name'], 'conditionally', 'the fake leaves out a claim that has no value'),
  ...retyped(
    'IdToken',
    ['iat'],
    STRING,
    NUMBER,
    'the fake sends the issue time as a JSON number of seconds; the app never reads it'
  ),
  ...optional(
    'UserInfoResponseData',
    ['identity_assurance_level', 'credential_reference', 'transaction_identifier'],
    'never',
    'the fake leaves it out: the app declares it and never reads it'
  ),
  ...optional(
    'UserInfoResponseData',
    ['given_name', 'given_names', 'family_name', 'display_name', 'gender', 'address', 'picture', 'email'],
    'conditionally',
    'the fake leaves out a claim that has no value'
  ),
  ...retyped(
    'EvidenceMetadataResponseData',
    ['processes'],
    {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          process: {
            type: 'string',
            enum: [
              'IDIM L3 Remote Non-BCSC Identity Verification',
              'IDIM L3 Remote Non-photo BCSC Identity Verification',
            ],
          },
          evidence_types: { type: 'array', items: { $ref: '#/definitions/EvidenceType' } },
        },
        required: ['process', 'evidence_types'],
      },
    },
    sentProcesses,
    'the app compares process with its CardProcess names, which this type’s literals do not match'
  ),
]
