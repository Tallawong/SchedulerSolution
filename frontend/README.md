# ParishSchedulerUI

This project was generated using [Angular CLI](https://github.com/angular/angular-cli) version 22.0.4.

## Development server

To start a local development server, run:

```bash
ng serve
```

Once the server is running, open your browser and navigate to `http://localhost:4200/`. The application will automatically reload whenever you modify any of the source files.

## Creating accounts

Select the **User** or **Admin** role in the tree and click **Add Account...** to create a top-level account. The selected role is the initial value and can be changed in the form. Select an existing account instead to create a child linked to it; children are created as users and cannot be assigned a spouse during creation. Children can have children of their own.

Accounts export has bold, frozen headers in the `Users` worksheet: Title, First Name, Last Name, Email, Phone Number, Date of Birth, Password, Tasks, Team Group, Parent Row, and Spouse Row. Import accepts these headers (case-insensitive, ignoring surrounding spaces) and older headerless workbooks. Parent Row, Spouse Row, and Unavailability User Row always refer to actual Excel rows; new exports start account data at row 2. Do not add or remove a header manually without updating those references. Passwords remain blank in exports; supply passwords before importing or explicitly enable the testing password option. Existing administrator-exclusion and import-replacement behavior is unchanged.

## Weekend time slots

On the Time Slots page, choose a year and select **Generate weekend slots**. The server's `WeekendTimeSlots` configuration in `backend\appsettings.json` controls the times for each day, using 24-hour `HH:mm` values. The default is Saturday at 06:00 and Sunday at 08:30 and 10:00. Omit a day to generate none for it; at least one Saturday or Sunday time is required. Invalid or duplicate times are rejected. Configuration changes require the server to reload or restart.

`WeekendDefaultTasks` in `backend\appsettings.json` supplies optional default task lists for individual day/time pairs. Each entry has a `Time` matching `WeekendTimeSlots` and a `Tasks` array, for example `{ "Time": "08:30", "Tasks": [ "Reader1", "Reader2", "Reader2" ] }`. Task names must match existing task configurations exactly. Repeat a name to request multiple people, up to 10 per task. Omitted entries and empty arrays produce slots without tasks. Invalid names, duplicate entries and times not present in `WeekendTimeSlots` are rejected; update the defaults when changing the configured times.

Generation includes past dates within the selected year and never creates dates outside that year. Defaults apply only to newly created slots; existing slots at the same date and time are preserved, including their tasks and previously generated midnight slots. Select a slot to adjust its tasks before using it for scheduling.

Time slots are displayed chronologically by default, including after updates. Use the column headings to choose a different sort order. **Delete All Time Slots** removes every saved time slot and its assigned tasks after confirmation; existing schedules are not deleted.

The number of slots per page adjusts to the available height, including more than five when space permits. On narrow or very short screens, scrolling may still be needed to reach all controls.

Time Slots import accepts the first worksheet with date/time in column A and optional space-separated tasks in column B. Use Excel date/time values or `dd-MM-yyyy HH:mm` text. The first row may contain `Date` and `Tasks` headers, so files produced by **Export to Excel** can be imported again; headerless files remain supported. Import replaces all existing time slots only after the spreadsheet passes validation.

## Code scaffolding

Angular CLI includes powerful code scaffolding tools. To generate a new component, run:

```bash
ng generate component component-name
```

For a complete list of available schematics (such as `components`, `directives`, or `pipes`), run:

```bash
ng generate --help
```

## Building

To build the project run:

```bash
ng build
```

This will compile your project and store the build artifacts in the `dist/` directory. By default, the production build optimizes your application for performance and speed.

## Running unit tests

To execute unit tests with the [Vitest](https://vitest.dev/) test runner, use the following command:

```bash
ng test
```

## Running end-to-end tests

For end-to-end (e2e) testing, run:

```bash
ng e2e
```

Angular CLI does not come with an end-to-end testing framework by default. You can choose one that suits your needs.

## Additional Resources

For more information on using the Angular CLI, including detailed command references, visit the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.

JD - this has been removed
We have installed ngxsmk-datepicker package.ngxsmk-datepicker is a high-performance, enterprise-ready date and range picker engineered for the modern Angular ecosystem (v17+). Built from the ground up with Angular Signals, it delivers a seamless, zoneless-ready experience for both desktop and mobile (Ionic) applications. (https://github.com/toozuuu/ngxsmk-datepicker#usage)
Hopefully it uses a highly requested feature called segmented keyboard entry: * The date/time layout is broken down into semantic visual segments (e.g., MM, DD, YYYY or hh, mm, aa). * Auto-advancing cursor: When a user types a complete, valid value into one segment (for instance, typing 1 then 2 for December, or 2 and 0 for the day), the cursor automatically advances focus to the next logical segment without forcing the user to type a slash / or press the arrow keys.
