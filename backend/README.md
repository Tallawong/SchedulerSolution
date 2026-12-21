 # aspnet-core-3-signup-verification-api

ASP.NET Core 3.1 - Boilerplate API with Email Sign Up, Verification, Authentication & Forgot Password

For Documentation and instructions see https://jasonwatmore.com/post/2020/07/06/aspnet-core-3-boilerplate-api-with-email-sign-up-verification-authentication-forgot-password

Agents2Tasks Github project:
https://github.com/JamesBremner/Agents2Tasks
A

## Shared email addresses

An account may use an existing email address if its spouse or direct parent uses it. Multiple children can share their parent's address, but each account using the address must have a different date of birth. Existing accounts are not revalidated when a relationship changes without an email change.

Public registration cannot establish family relationships, so a registration using an existing address does not create an account. Spreadsheet imports cannot specify family relationships; different accounts in an import therefore cannot share an address. Email conflicts are checked before the import removes existing non-admin accounts. Other import failures can still occur after those accounts have been removed.
