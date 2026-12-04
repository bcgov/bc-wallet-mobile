// Alert interaction types (display, action ie: 'OK' button pressed)
export enum AlertInteractionEvent {
  ALERT_DISPLAY = 'alert_display',
  ALERT_ACTION = 'alert_action',
}

/**
 * App event codes
 *
 * Includes:
 *    - Alert events
 *    - Error events
 */
export enum AppEventCode {
  GENERAL = 'general',
  UNKNOWN_APP_ERROR = 'unknown_app_error', // Non-IAS error code
  REPORT_PROBLEM = 'report_problem', // Non-IAS error code
  ADD_CARD_CAMERA_BROKEN = 'add_card_camera_broken',
  ADD_CARD_DYNAMIC_REGISTRATION = 'add_card_dynamic_registration', //being tracked
  ADD_CARD_INCORRECT_OS = 'add_card_incorrect_os',
  ADD_CARD_KEYPAIR_GENERATION = 'add_card_keypair_generation',
  ADD_CARD_PIN_STORE = 'add_card_pin_store',
  ADD_CARD_PROVIDER = 'add_card_provider',
  ADD_CARD_SERVER_CONFIGURATION = 'add_card_server_configuration',
  ADD_CARD_SERVER_ERROR = 'add_card_server_error',
  ADD_CARD_TERMS_OF_USE = 'add_card_terms_of_use',
  TERMS_OF_USE_LOAD_FAILED = 'terms_of_use_load_failed', // Non-IAS error code — GET /v3/terms fetch failure
  WEBVIEW_LOAD_FAILED = 'webview_load_failed', // Non-IAS error code — WebView onError (native load failure)
  WEBVIEW_HTTP_ERROR = 'webview_http_error', // Non-IAS error code — WebView onHttpError (non-2xx response)
  ADD_CARD_DYNAMIC_REGISTRATION_APPVERSION_NOT_SUPPORTED = 'add_card_dynamic_registration_appversion_not_supported',
  CAMERA_ERROR = 'camera_error', // Non-IAS error code
  ANDROID_APP_UPDATE_REQUIRED = 'android_app_update_required',
  ANDROID_DEVICE_PROTECTION_REQUIRED = 'android_device_protection_required',
  CARD_EXPIRED_WILL_REMOVE = 'card_expired_will_remove',
  CARD_STATUS_ADDITIONAL_CARD = 'card_status_additional_card',
  CARD_CANCELLED_DUE_TO_INACTIVITY = 'card_cancelled_due_to_inactivity',
  CARD_STATUS_CANCELLED = 'card_status_cancelled',
  CARD_STATUS_CANCELLED_BY_USER = 'card_status_cancelled_by_user',
  CARD_STATUS_EXPIRED = 'card_status_expired',
  CARD_STATUS_REMOVED = 'card_status_removed',
  CARD_STATUS_UPDATED = 'card_status_updated',
  CARD_TYPE_CHANGED = 'card_type_changed',
  CLOCK_SKEW_ERROR = 'clock_skew_error',
  DATA_USE_WARNING = 'data_use_warning',
  INVALID_PAIRING_CODE = 'invalid_pairing_code',
  INVALID_TOKEN = 'invalid_token',
  IN_CALL_HAVING_TROUBLE = 'in_call_having_trouble',
  IOS_APP_UPDATE_REQUIRED = 'ios_app_update_required',
  IOS_DEVICE_PROTECTION_REQUIRED = 'ios_device_protection_required',
  LOGIN_DEVICE_ERROR = 'login_device_error',
  LOGIN_PARSE_URI = 'login_parse_uri',
  LOGIN_REJECTED_400 = 'login_rejected_400',
  LOGIN_REJECTED_401 = 'login_rejected_401',
  LOGIN_REJECTED_403 = 'login_rejected_403',
  LOGIN_REMEMBERED_DEVICE_INVALID_PAIRING_CODE = 'login_remembered_device_invalid_pairing_code',
  LOGIN_SAME_DEVICE_INVALID_PAIRING_CODE = 'login_same_device_invalid_pairing_code',
  LOGIN_SERVER_ERROR = 'login_server_error',
  NO_INTERNET = 'no_internet',
  NO_TOKENS_RETURNED = 'no_tokens_returned',
  PHYSICAL_CARD_WILL_EXPIRE = 'physical_card_will_expire',
  PROBLEM_WITH_CONNECTION = 'problem_with_connection',
  RESTART_VERIFICATION = 'restart_verification',
  SERVER_ERROR = 'server_error',
  UNKNOWN_SERVER_ERROR = 'unknown_server_error', // Non-IAS error code
  SERVER_TIMEOUT = 'server_timeout',
  UNSECURED_NETWORK = 'unsecured_network',
  USER_INPUT_BIRTHDATE_EMPTY = 'user_input_birthdate_empty',
  USER_INPUT_CSN_EMPTY = 'user_input_csn_empty',
  USER_INPUT_EXPIRED_VERIFY_REQUEST = 'user_input_expired_verify_request',
  USER_INPUT_INVALID_CSN = 'user_input_invalid_csn',
  USER_INPUT_PAIRING_CODE_EMPTY = 'user_input_pairing_code_empty',
  VALID_CREDENTIAL_EMPTY_KEYCHAIN = 'valid_credential_empty_keychain',
  VERIFY_NOT_COMPLETE = 'verify_not_complete',
  VERIFY_COMPLETE_FEEDBACK = 'verify_complete_feedback',
  ERR_100_FAILED_TO_WRITE_LOCAL_STORAGE = 'err_100_failed_to_write_local_storage',
  DEVICE_STORAGE_FULL = 'device_storage_full', // Non-IAS error code
  ERR_101_FAILED_TO_READ_LOCAL_STORAGE = 'err_101_failed_to_read_local_storage',
  ERR_102_CLIENT_REGISTRATION_UNEXPECTEDLY_NULL = 'err_102_client_registration_unexpectedly_null',
  // ERR_103_AUTHORIZATION_REQUEST_UNEXPECTEDLY_NULL deprecated in V4
  // ERR_104_CREDENTIAL_UNEXPECTEDLY_NULL deprecated in V4
  ERR_105_UNABLE_TO_DECRYPT_AND_VERIFY_ID_TOKEN = 'err_105_unable_to_decrypt_and_verify_id_token',
  ERR_106_UNABLE_TO_DESERIALIZE_ID_TOKEN = 'err_106_unable_to_deserialize_id_token',
  ERR_107_UNABLE_TO_PARSE_JWT_TOKENS = 'err_107_unable_to_parse_jwt_tokens',
  ERR_108_UNABLE_TO_DELETE_KEY_PAIR = 'err_108_unable_to_delete_key_pair',
  ERR_109_FAILED_TO_DESERIALIZE_JSON = 'err_109_failed_to_deserialize_json', //being tracked
  ERR_110_UNABLE_TO_DECRYPT_JWE = 'err_110_unable_to_decrypt_jwe',
  ERR_111_UNABLE_TO_VERIFY_MISSING_JWK = 'err_111_unable_to_verify_missing_jwk',
  ERR_112_JWS_VERIFICATION_FAILED = 'err_112_jws_verification_failed',
  ERR_113_UNABLE_TO_VERIFY_JOSE_EXCEPTION = 'err_113_unable_to_verify_jose_exception',
  ERR_114_FAILED_TO_GET_CLAIMS_SET_AFTER_DECRYPT_AND_VERIFY = 'err_114_failed_to_get_claims_set_after_decrypt_and_verify',
  ERR_115_VIDEO_SERVICE_HOURS_UNEXPECTEDLY_NULL = 'err_115_video_service_hours_unexpectedly_null', //being tracked
  VIDEO_SERVICE_HOURS_MALFORMED_TIME = 'video_service_hours_malformed_time',
  ERR_115_FAILED_TO_SERIALIZE_JSON = 'err_115_failed_to_serialize_json',
  ERR_116_VIDEO_CAPTURE_ERROR = 'err_116_video_capture_error',
  ERR_116_PROVIDER_UNEXPECTEDLY_NULL = 'err_116_provider_unexpectedly_null',
  ERR_117_FAILED_TO_PARSE_JWS = 'err_117_failed_to_parse_jws',
  ERR_118_FAILED_TO_RETRIEVE_TOKEN_EXPIRY = 'err_118_failed_to_retrieve_token_expiry',
  ERR_119_TOKEN_UNEXPECTEDLY_NULL = 'err_119_token_unexpectedly_null',
  ERR_120_CLIENT_REGISTRATION_FAILURE = 'err_120_client_registration_failure',
  ERR_120_TOJSON_METHOD_FAILURE = 'err_120_tojson_method_failure',
  ERR_120_TOJSONSTRING_METHOD_FAILURE = 'err_120_tojsonstring_method_failure',
  ERR_120_KEYCHAIN_KEY_EXISTS_ERROR = 'err_120_keychain_key_exists_error',
  ERR_120_KEYCHAIN_KEY_DOESNT_EXIST_ERROR = 'err_120_keychain_key_doesnt_exist_error',
  ERR_120_KEYCHAIN_KEY_GENERATION_ERROR = 'err_120_keychain_key_generation_error',
  ERR_120_KEYCHAIN_UNAVAILABLE_ERROR = 'err_120_keychain_unavailable_error',
  ERR_120_JWT_DEVICE_INFO_ERROR = 'err_120_jwt_device_info_error',
  ERR_121_REGISTRATION_KEY_NOT_CONFIRMED = 'err_121_registration_key_not_confirmed',
  ERR_206_MISSING_OR_NULL_VALUES_IN_JSON_RESPONSE = 'err_206_missing_or_null_values_in_json_response', //being tracked
  ERR_207_UNABLE_TO_SIGN_CLAIMS_SET = 'err_207_unable_to_sign_claims_set',
  ERR_208_UNEXPECTED_NETWORK_CALL_EXCEPTION = 'err_208_unexpected_network_call_exception', //being tracked
  ERR_209_BAD_REQUEST = 'err_209_bad_request',
  ERR_210_UNAUTHORIZED = 'err_210_unauthorized',
  FORBIDDEN = 'forbidden',
  NOT_FOUND = 'not_found',
  CONFLICT = 'conflict',
  ERR_212_RETRY_LATER = 'err_212_retry_later',
  ERR_211_SERVER_OUTAGE = 'err_211_server_outage',
  ERR_213_FAILED_CREATING_CLIENT_REGISTRATION = 'err_213_failed_creating_client_registration',
  ERR_299_KEYS_OUT_OF_SYNC = 'err_299_keys_out_of_sync', //being tracked
  ERR_221_FETCHED_PROVIDER_NULL_EXCEPTION = 'err_221_fetched_provider_null_exception',
  ERR_400_FAILED_TO_RETRIEVE_STRING_RESOURCE = 'err_400_failed_to_retrieve_string_resource',
  ERR_300_EMPTY_RESPONSE = 'err_300_empty_response',
  ERR_500_INVALID_URL = 'err_500_invalid_url',
  ERR_501_INVALID_REGISTRATION_REQUEST = 'invalid_registration_request',
  // Device Authorization (device/code) card-status errors — 400 responses from the device
  // authorization endpoint, distinguishing why the card/registration was rejected.
  INVALID_PARAMETER = 'invalid_parameter',
  CARD_NOT_FOUND = 'card_not_found',
  CARD_INACTIVE = 'card_inactive',
  CARD_EXPIRED = 'card_expired',
  EVIDENCE_BCSC_CARD_ALREADY_ADDED = 'evidence_bcsc_card_already_added', // Non-IAS error code — the registered BC Services Card scanned again as the additional photo ID
  CARD_REPLACED = 'card_replaced',
  CARD_CANCELLED = 'card_cancelled',
  CARD_RENEWED = 'card_renewed',
  NON_PHOTO_CARD = 'non_photo_card',
  CARD_PROBLEM = 'card_problem',
  ADDITIONAL_CARD = 'additional_card',
  UNDER_MINIMUM_AGE = 'under_minimum_age',
  OVER_MAXIMUM_AGE = 'over_maximum_age',
  TOO_MANY_MOBILE_CARDS = 'too_many_mobile_cards',
  AUTHORIZATION_PENDING = 'authorization_pending',
  RATE_IN_APP_STORE = 'rate_in_app_store',
  VOLUME_TOO_LOW = 'volume_too_low',
  CANCEL_PENDING_BACKCHECK_VERIFICATION = 'cancel_pending_backcheck_verification',
  INCOMPLETE_REMOTE_VERIFICATION = 'incomplete_remote_verification',
  CONFIRM_CANCEL_MOBILE_CARD_SETUP = 'confirm_cancel_mobile_card_setup',
  TOO_MANY_ATTEMPTS = 'too_many_attempts',
  INVALID_QR_CODE = 'invalid_qr_code',
  UNRECOGNIZED_QR_CODE = 'unrecognized_qr_code',
  PAIRING_CODE_SCANNED_DURING_TRANSFER = 'pairing_code_scanned_during_transfer',
  ACCOUNT_TRANSFER_ERROR = 'account_transfer_error', // Non-IAS error code
  ACCOUNT_TRANSFER_UNAVAILABLE = 'account_transfer_unavailable', // Non-IAS error code
  CREDENTIAL_QR_SCAN_FAILED = 'credential_qr_scan_failed', // Non-IAS error code
  NON_BCSC_ACCEPT_CONDITIONS = 'non_bcsc_accept_conditions',
  NON_BCSC_HAS_BEEN_DISABLED = 'non_bcsc_has_been_disabled',
  DELETE_VERIFY_REQUEST_ERROR = 'delete_verify_request_error',
  VERIFY_STEPS_INCOMPLETE = 'verify_steps_incomplete',
  CONFIRM_TO_CONTINUE = 'confirm_to_continue',
  INFORMATION_REQUIRED = 'information_required',
  APP_SETUP_NOT_COMPLETE = 'app_setup_not_complete',
  NEW_UPDATE_AVAILABLE = 'new_update_available',
  EMAIL_ADDRESS_EMPTY = 'email_address_empty',
  EMAIL_VERIFICATION_CODE_EMPTY = 'email_verification_code_empty',
  EMAIL_VERIFICATION_CODE_INVALID = 'email_verification_code_invalid',
  EMAIL_ADDRESS_INVALID = 'email_address_invalid',
  CONFIRM_SKIP_EMAIL_ADDRESS = 'confirm_skip_email_address',
  FORGET_ALL_PAIRINGS = 'forget_all_pairings',
  LIVE_CALL_FILE_UPLOAD_ERROR = 'live_call_file_upload_error', // Non-IAS error code
  FILE_UPLOAD_ERROR = 'file_upload_error',
  EVIDENCE_SUBMIT_ALREADY_RECORDED = 'evidence_submit_already_recorded', // Non-IAS error code — analytics only, never alerted (#4928)
  NO_DOCUMENT_NUMBER_ENTERED_ERROR = 'no_document_number_entered_error',
  VIDEO_VERIFY_NOT_COMPLETE = 'video_verify_not_complete',
  VIDEO_PROMPTS_MISSING = 'video_prompts_missing',
  REMOVE_UNVERIFIED_CARD = 'remove_unverified_card',
  REMOVE_VERIFIED_CARD = 'remove_verified_card',
  ALREADY_VERIFIED = 'already_verified',
  IGNORED = 'ignored',
  BETA_FEEDBACK_PROMPT_IOS = 'beta_feedback_prompt_ios',
  CANCEL_VERIFICATION_REQUEST = 'cancel_verification_request',
  REMOTE_VERIFICATION_PENDING = 'remote_verification_pending',
  CANCEL_MOBILE_CARD_SETUP = 'cancel_mobile_card_setup',
  NON_BCSC_WAS_DISABLED = 'non_bcsc_was_disabled',
  TOO_MANY_ACTIVE_ACCOUNTS = 'too_many_active_accounts',
  DEVICE_AUTHORIZATION_ERROR = 'device_authorization_error',
  INVALID_CLIENT_METADATA = 'invalid_client_metadata',
  DEVICE_AUTHENTICATION_ERROR = 'device_authentication_error', // Non-IAS error code
  FATAL_UNRECOVERABLE_ERROR = 'fatal_unrecoverable_error', // Non-IAS error code
  UNKNOWN_ERROR_BOUNDARY_ERROR = 'unknown_error_boundary_error', // Non-IAS error code
  // Wallet/Agent Errors
  STATE_LOAD_ERROR = 'state_load_error', // Non-IAS error code
  AGENT_INITIALIZATION_ERROR = 'agent_initialization_error', // Non-IAS error code
  WALLET_SECRET_NOT_FOUND = 'wallet_secret_not_found', // Non-IAS error code
  WALLET_KEY_ROTATION_ERROR = 'wallet_key_rotation_error', // Non-IAS error code
  MEDIATOR_SWITCH_ERROR = 'mediator_switch_error', // Non-IAS error code
  // BCID/Connection Errors
  PARSE_INVITATION_ERROR = 'parse_invitation_error', // Non-IAS error code
  RECEIVE_INVITATION_ERROR = 'receive_invitation_error', // Non-IAS error code
  LEGACY_DID_ERROR = 'legacy_did_error', // Non-IAS error code
  APP_TO_APP_URL_ERROR = 'app_to_app_url_error', // Non-IAS error code
  SERVICE_CARD_AUTH_ERROR = 'service_card_auth_error', // Non-IAS error code
  // Attestation Errors
  ATTESTATION_BAD_INVITATION = 'attestation_bad_invitation', // Non-IAS error code
  ATTESTATION_CONNECTION_ERROR = 'attestation_connection_error', // Non-IAS error code
  ATTESTATION_NONCE_ERROR = 'attestation_nonce_error', // Non-IAS error code
  ATTESTATION_GENERATION_ERROR = 'attestation_generation_error', // Non-IAS error code
  ATTESTATION_VALIDATION_ERROR = 'attestation_validation_error', // Non-IAS error code
  ATTESTATION_AGENT_UNDEFINED = 'attestation_agent_undefined', // Non-IAS error code
  ATTESTATION_INTEGRITY_UNAVAILABLE = 'attestation_integrity_unavailable', // Non-IAS error code
  ATTESTATION_GENERAL_PROOF_ERROR = 'attestation_general_proof_error', // Non-IAS error code
  ATTESTATION_REQUEST_ERROR = 'attestation_request_error', // Non-IAS error code
  ATTESTATION_UNSUPPORTED_PLATFORM = 'attestation_unsupported_platform', // Non-IAS error code
  // Auto Credential Provisioning Errors
  AUTO_CRED_BAD_INVITATION = 'auto_cred_bad_invitation',
  AUTO_CRED_CONNECTION_ERROR = 'auto_cred_connection_error',
  AUTO_CRED_PROOF_ERROR = 'auto_cred_proof_error',
  AUTO_CRED_OFFER_ERROR = 'auto_cred_offer_error',
  AUTO_CRED_GENERAL_ERROR = 'auto_cred_general_error',
  AUTO_CRED_ACCOUNT_SUSPENDED = 'auto_cred_account_problem', // we want to avoid displaying the word 'suspended'
  AUTO_CRED_ACCOUNT_DEACTIVATED = 'auto_cred_account_deactivated',
  // Account Errors
  ACCOUNT_NOT_FOUND = 'account_not_found', // Non-IAS error code
  ACCOUNT_NOT_REGISTERED = 'account_not_registered', // Non-IAS error code
  // Native module errors (#3419) — distinct codes for bcsc-core native rejections
  TOKEN_SAVE_FAILED = 'token_save_failed', // Non-IAS error code
  TOKEN_DELETE_FAILED = 'token_delete_failed', // Non-IAS error code
  JWT_ENCRYPTION_FAILED = 'jwt_encryption_failed', // Non-IAS error code
  JWT_CREATION_FAILED = 'jwt_creation_failed', // Non-IAS error code
  NATIVE_STORAGE_READ_FAILED = 'native_storage_read_failed', // Non-IAS error code
  NATIVE_STORAGE_WRITE_FAILED = 'native_storage_write_failed', // Non-IAS error code
  NATIVE_STORAGE_DELETE_FAILED = 'native_storage_delete_failed', // Non-IAS error code
  KEY_EXPORT_FAILED = 'key_export_failed', // Non-IAS error code
  KEY_OPERATION_ERROR = 'key_operation_error', // Non-IAS error code
  NO_SIGNING_KEYS = 'no_signing_keys', // Non-IAS error code
  DEVICE_AUTH_UNAVAILABLE = 'device_auth_unavailable', // Non-IAS error code
  DEVICE_SECURITY_SETUP_FAILED = 'device_security_setup_failed', // Non-IAS error code
  UUID_NOT_FOUND = 'uuid_not_found', // Non-IAS error code
  NATIVE_INVALID_PARAMETERS = 'native_invalid_parameters', // Non-IAS error code
  NATIVE_ACCOUNT_ID_NOT_FOUND = 'native_account_id_not_found', // Non-IAS error code
  DCR_BODY_BUILD_FAILED = 'dcr_body_build_failed', // Non-IAS error code
  DEVICE_CODE_REQUEST_FAILED = 'device_code_request_failed', // Non-IAS error code
  PIN_SET_FAILED = 'pin_set_failed', // Non-IAS error code
  PIN_DELETE_FAILED = 'pin_delete_failed', // Non-IAS error code
  PIN_OPERATION_ERROR = 'pin_operation_error', // Non-IAS error code
  UNMAPPED_NATIVE_ERROR = 'unmapped_native_error', // Non-IAS error code
}

const AppEventCodeSet = new Set<string>(Object.values(AppEventCode))

/**
 * Type guard to check if a given value is a valid AppEventCode.
 *
 * @param value - The string value to check.
 * @returns True if the value is a valid AppEventCode, false otherwise.
 */
export const isAppEventCode = (value: unknown): value is AppEventCode => {
  return typeof value === 'string' && AppEventCodeSet.has(value)
}
