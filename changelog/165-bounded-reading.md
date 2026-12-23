- An attachment, a mail, an external calendar or a model's answer can no longer hang the server, nor make it hold more
  than a bounded amount. A file made for it (a PDF or an old `.xls` of a few KB, a calendar with thousands of series)
  could stop the server for good until now; the worst ones tried are now read in a second or two. What passes a limit
  is read up to there. How much memory the reading takes on the server itself has not been measured.
  - A mail that cannot be read is kept all the same, with its sender and subject, and says so.
  - Ordinary mails, files and calendars are read as before.
