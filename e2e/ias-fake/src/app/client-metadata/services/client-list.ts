import type { ClientMetadata } from '../dto/client-metadata.dto.js'

const PHOTO = 'IDIM L3 Remote BCSC Photo Identity Verification'
const NON_PHOTO = 'IDIM L3 Remote BCSC Non-Photo Identity Verification'
const NON_BCSC = 'IDIM L3 Remote Non-BCSC Identity Verification'

const CLAIMS_DESCRIPTION = 'Your name, birthdate and address, to show you are who you say you are.'

// The app keeps bookmarks by `client_ref_id`, so these never change.
const refId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

// A function, so no two entries share the `credential_types_accepted` array.
const common = () =>
  ({
    application_type: 'web',
    claims_description: CLAIMS_DESCRIPTION,
    credential_types_accepted: ['app'],
  }) satisfies Partial<ClientMetadata>

/**
 * The BCSC account client plus three sample services. The account client has no sort order, so the app
 * keeps it off the Services tab; the samples are the listed services. `urlFor` builds the fake-hosted URLs;
 * a sample's own `client_uri` and `policy_uri` are a third party's addresses on reserved `.example.test` hosts.
 */
export const clientList = (urlFor: (path: string) => string): ClientMetadata[] => [
  {
    ...common(),
    client_ref_id: refId(1),
    client_name: 'BC Services Card Account',
    client_uri: urlFor('/account/'),
    initiate_login_uri: urlFor('/login/initiate'),
    allowed_identification_processes: [PHOTO, NON_PHOTO, NON_BCSC],
    bc_address: false,
    suppress_confirmation_info: true,
    suppress_bookmark_prompt: true,
  },
  {
    ...common(),
    client_ref_id: refId(2),
    client_name: 'Sample Service Alpha',
    client_uri: 'https://alpha.example.test/',
    initiate_login_uri: urlFor('/login/initiate'),
    policy_uri: 'https://alpha.example.test/privacy',
    client_description: 'A made-up service for testing the Services tab.',
    service_listing_sort_order: 1,
    allowed_identification_processes: [PHOTO, NON_PHOTO, NON_BCSC],
    bc_address: false,
    suppress_confirmation_info: false,
    suppress_bookmark_prompt: false,
  },
  {
    ...common(),
    client_ref_id: refId(3),
    client_name: 'Sample Service Bravo',
    client_uri: 'https://bravo.example.test/',
    client_description: 'A made-up service that needs a BC address.',
    service_listing_sort_order: 2,
    allowed_identification_processes: [PHOTO, NON_PHOTO],
    bc_address: true,
    suppress_confirmation_info: false,
    suppress_bookmark_prompt: false,
  },
  {
    ...common(),
    client_ref_id: refId(4),
    client_name: 'Sample Service Charlie',
    client_uri: 'https://charlie.example.test/',
    initiate_login_uri: urlFor('/login/initiate'),
    policy_uri: 'https://charlie.example.test/privacy',
    service_listing_sort_order: 3,
    allowed_identification_processes: [PHOTO],
    bc_address: false,
    suppress_confirmation_info: false,
    suppress_bookmark_prompt: false,
  },
]
