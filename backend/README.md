 # aspnet-core-3-signup-verification-api

ASP.NET Core 3.1 - Boilerplate API with Email Sign Up, Verification, Authentication & Forgot Password

For Documentation and instructions see https://jasonwatmore.com/post/2020/07/06/aspnet-core-3-boilerplate-api-with-email-sign-up-verification-authentication-forgot-password

Agents2Tasks Github project:
https://github.com/JamesBremner/Agents2Tasks
A

## Shared email addresses

An account may use an existing email address if its spouse or direct parent uses it. Multiple children can share their parent's address, but each account using the address must have a different date of birth. Existing accounts are not revalidated when a relationship changes without an email change.

Public registration cannot establish family relationships, so a registration using an existing address does not create an account.

### Account spreadsheet family relationships

The existing first nine columns remain unchanged. Column J optionally contains the parent's spreadsheet row number; column K optionally contains the spouse's spreadsheet row number. Use Excel's 1-based row numbers, and put the referenced account on an earlier row. For example, if the parent is on row 1 and the child is on row 3, enter `1` in cell J3. Leave the cell blank when there is no relationship. For spouses, enter the earlier spouse's row on the later spouse's row; the link is made in both directions. Children sharing a parent's email must reference that parent in column J. Each account sharing an email must have a different date of birth. Accounts can occupy multiple rows for different tasks; use the same name, email and date of birth, and repeat any relationship references consistently.

Existing administrators are retained. To reference one, include a row matching that administrator's name, email and date of birth before the referring row. Existing account relationships cannot be changed through repeated rows. Importing replaces non-admin accounts and their prior relationships; include family references for every relationship that should be recreated. The replacement and import run in one transaction, so an error restores the previous accounts and relationships.

## Account deletion

An administrator deleting a selected account also deletes all its descendants, including administrator descendants, and clears surviving spouse links. A non-administrator can delete only their own account and only if it has no descendants. Delete All requires an administrator and deletes every account, including all administrators and the signed-in account. The user is signed out, and the next person to register becomes an administrator. Account imports also require an administrator, but retain administrator accounts and clear their links to deleted accounts. Account replacement, relationship cleanup and spreadsheet import are transactional.
