- **Pages that start automations, and the assistant's turns, looked through for faults** (task 252). Put right:
  - With no AI model set up, a page's button starts its automation; only the steps that use the AI fail.
  - A button starts what it showed when it was pressed: if it, or a control it passes, had changed elsewhere or is not saved
    yet, nothing starts and it says so. A control changed with no connection says that it started nothing.
  - A page saved by a newer Boni is no longer shown empty, nor written over: it says so, and is whole again once Boni is
    updated.
  - What is closed to the AI stays closed: the title of a closed row chosen in a page's control, what «Poner valor» puts in
    one, and what the assistant had read before you closed it, while it waited for your answer.
  - Asked to delete, change or copy something that is not there, Boni says it could not, where since the last release it
    could answer that it was done, or leave a copy half empty.

Needs:
- The server of this release before the desktop app, for the button that says that the page had changed.
