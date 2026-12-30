/** Module-local route names: these routes are not part of `IasRoute`. */
export const TestApiRoute = {
  AddressUpdate: 'test_api_address_update',
  CardRenewal: 'test_api_card_renewal',
  CardStatus: 'test_api_card_status',
  CreateAccount: 'test_api_create_account',
  Decision: 'test_api_decision',
  EmailComplete: 'test_api_email_complete',
  MobileAppExpiry: 'test_api_mobile_app_expiry',
  MobileAppStatus: 'test_api_mobile_app_status',
  Token: 'test_api_token',
} as const
