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

Column H (tasks) can be empty, provided column I (group) is also empty. Accounts without tasks are excluded from schedule generation until tasks are assigned.

For isolated development testing only, the account import page offers an unchecked option to use the known password `admin` for blank password cells. The backend rejects this option outside the Development environment. Supplied passwords remain unchanged, and retained administrators' passwords are not changed. The password is not forced to change: users must use Forgot Password, with working email, before the test accounts are exposed to others. Never use this option with real users or production data.

Existing administrators are retained and matching rows are skipped, including their passwords and tasks. A row is recognized by email and date of birth and must match the administrator's name. Such rows can still be referenced by later parent or spouse rows. The format has no role column, so an administrator not already present cannot be identified as one. Existing relationships to deleted users are cleared, and a new spouse reference may update a retained administrator's reciprocal link. Importing replaces non-admin accounts and their prior relationships; include family references for every relationship that should be recreated. A workbook with no non-administrator accounts is rejected. The replacement and import run in one transaction, so an error restores the previous accounts and relationships.

An optional `Unavailability` worksheet can be imported with headers `User Row`, `Start`, and `End` in columns A–C. Each `User Row` is the 1-based worksheet row in the first (`Users`) worksheet; start and end values use `yyyy-MM-dd'T'HH:mm`, and end must be after start. When the worksheet is present, periods replace the existing periods for non-administrator accounts listed in `Users`; accounts without period rows have no periods after import. Rows referencing administrators are skipped and their existing periods remain unchanged.

### Account tree export

The administrator-only Excel report contains two worksheets:

#### `Users`

This worksheet has no header row and keeps the sample account-import column layout. The first account is on worksheet row 1.

| Column | Field         | Notes                                                 |
| ------ | ------------- | ----------------------------------------------------- |
| A      | Title         |                                                       |
| B      | First name    |                                                       |
| C      | Last name     |                                                       |
| D      | Email         |                                                       |
| E      | Phone         |                                                       |
| F      | Date of birth |                                                       |
| G      | Password      | Always blank; stored passwords cannot be recovered.   |
| H      | Tasks         | Task names and preferred times are combined.          |
| I      | Team group    |                                                       |
| J      | Parent row    | The parent’s 1-based worksheet row, or blank.         |
| K      | Spouse row    | The earlier spouse’s 1-based worksheet row, or blank. |

#### `Unavailability`

This worksheet has a header row on row 1. Each following row represents one unavailable period; accounts with multiple periods have multiple rows. `User Row` refers to the 1-based data row of that account in `Users` (which has no header row).

| Column | Field    | Notes                                          |
| ------ | -------- | ---------------------------------------------- |
| A      | User Row | Row number of the account in `Users`.          |
| B      | Start    | Start date and time of the unavailable period. |
| C      | End      | End date and time; the end is exclusive.       |

Export reloads account data, including unavailability periods, before creating the workbook. The tree filter exports matching non-administrator accounts together with non-administrator parents or spouses needed to resolve relationship references. Administrators and their unavailability periods are excluded, and links to an administrator have blank parent or spouse cells. Importing this workbook without restoring those references can remove those relationships, or fail when users share an administrator's email. To preserve such relationships, add matching administrator reference rows before their related users and set the appropriate row numbers. The `Unavailability` worksheet includes periods for exported users. Since passwords are blank, importing normally requires supplying passwords; the development-only test option described above is an exception.

## Account deletion

An administrator deleting a selected account also deletes all its descendants, including administrator descendants, and clears surviving spouse links. A non-administrator can delete only their own account and only if it has no descendants. Delete All Users requires an administrator and deletes all non-administrator accounts while retaining every administrator and the signed-in session. Parent and spouse links from retained administrators to deleted accounts are cleared. Account imports also require an administrator and retain administrator accounts. Account deletion, relationship cleanup and spreadsheet import are transactional.

## Acronyms

- **MAS** - Ministry of Altar Servers
- **EMHC** - Extraordinary Minister of Holy Communion
