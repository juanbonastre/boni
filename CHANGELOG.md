# Changelog

One entry per release: what the owner can try, and what each app needs. The server's version is the Docker image tag
(`boni-calendar-server:0.8.N`); Boni's desktop app is `apps/boni-desktop` (`release/boni_0.4.N_amd64.deb`); Boni
Calendar's desktop app is `apps/calendar-desktop` (`release/boni-calendar-desktop_0.8.N_amd64.deb`); the Android apps
come from the CI's APK (Obtainium). Older releases: the Boni note «Boni: registro y relevos anteriores».
A pull request's line lives in a fragment of its own under `changelog/` until the release collects it into its entry
(`changelog/README.md`).

## 2027-01-02 (eighty-sixth) — server 0.8.160 · Boni desktop 0.4.129 · Boni Android

What it brings is the chat of Boni, tried by hundreds of everyday requests and mended: the automations it is asked for work
again, and it says fewer things that are not so. Also the Claude plan, which can look at your data before it answers, and
forms and lists where what is typed is always seen.

Needs:
- **The server, 0.8.160**, from «Ajustes → Servidor», also on the phone, or by asking an assistant for it, with the
  owner's one-time code. No copy by hand, because the piece copies the databases with the server stopped. It is the one
  with what changes in the chat, which needs nothing else.
- **Boni Android, 0.2.877**, from main, through Obtainium.
- **Boni desktop, 0.4.129**, with «Actualizar» in «Ajustes → Escritorio».
- In any order. Boni Calendar's apps do not change.
- **Release 85 can be skipped**: this one carries it. It was tried straight over 0.8.158 (release 83). Over an older one it
  does all that releases 75, 77, 78, 79, 81, 82, 83 and 85 say under their own «Needs», in the same order.
- «Mirar tus datos antes de contestar» of «Tu plan de Claude» is off until it is turned on, and each message then asks
  Claude several times.
- The databases do not change. Going back to 0.8.159 or 0.8.158 is possible and loses nothing; there, the Claude plan
  answers as before, without looking.

Not verified: the chat with the owner's own data; the Claude plan looking with the owner's own plan; a real phone; the
owner's own server.

What it brings:
- **Your Claude plan can look at your data before it answers.** A switch of its own in Ajustes → Modelos → «Tu plan de Claude»,
  off for now: with it, and with «Mirar tus datos antes de contestar» of «Chat» on, the plan looks, then answers, as the other
  models do. Each message asks Claude several times instead of once. Off, it answers as before.
- **What waits and what is typed are always in sight.** An automation that a connected assistant proposes is in the
  Bandeja also with Boni's models off, where it said «Sin propuestas» before. On the phone the Bandeja's number is there
  as soon as the app opens, on any screen. With a window open over everything (Ajustes, «Publicar»), `Ctrl+K` no longer
  opens the search behind it, where what was typed went unseen and Enter changed the page underneath. A menu opens over
  Boni's floating window, a condition of an automation («amount», «menor que», «-100») is read whole, and a run's buttons
  stay in their box beside the open Bandeja.
- **What is typed in a form is seen with something already chosen.** In «Apuntar gasto», with a category or a person
  chosen, the list of names opened over the box being typed in; it opens under it now. In an automation, the field of
  «Buscar por» is read whole.
- **«Cada lunes a las 8 dime lo que tengo esa semana» works again in the chat.** An automation asked for in the conversation had
  ended in an error since release 75. Boni now writes it with the same hand as «Pedir a Boni», with its day and its time, and
  leaves it as a card: you open the draft and publish it.
- **The chat says fewer things that are not so.** Tried over an invented account of several years, and mended: weekdays that did
  not go with their date, «no hay ningún correo» when there was one, empty tables, things you had undone told as done,
  something already accepted told as waiting for you, and hours in another time zone.
- **«I did not look there».** When a search of the chat finds nothing and you keep a collection closed to the models, a line under
  the answer names it, so that «no aparece» is not taken for an answer about your diary.
- **Reminders.** Asked to remind you of something, Boni knows which of your calendars ring, and is told to say when what it
  writes down will not.
- **Undoing by asking.** «Deshaz lo último» failed when Boni looked at something before undoing it. Now it undoes it.
- **Clearer cards and tables.** A card that waits for your yes names each thing by its title, its collection and its day, not by
  its code. A table's columns have the names of your properties.

## 2027-01-02 (eighty-fifth) — server 0.8.159 · Boni desktop 0.4.128 · Boni Android

What it brings is, above all, a chat that answers about a full account: asked for a chart of the open tasks, it stopped
when they were many, and with Kimi it got stuck. Also an automation's change published from the phone, the notices'
connection seen at a glance, the links of «Tu plan de ChatGPT» and «Tu plan de Claude» in the desktop app, and a bank's
account in dollars kept apart from the one in euros.

Needs:
- **The server, 0.8.159**, from «Ajustes → Servidor», also on the phone, or by asking an assistant for it, with the
  owner's one-time code. No copy by hand, because the piece copies the databases with the server stopped. It is the one
  with the chat's mend, which needs nothing else. Better before connecting a bank that gives accounts in several
  currencies: an older one may read only one of them.
- **Boni Android, 0.2.873**, from main, through Obtainium: «Publicar» in an automation, and «Conectado» in its own line
  in «Ajustes → Avisos».
- **Boni desktop, 0.4.128**, with «Actualizar» in «Ajustes → Escritorio»: in it, the links of «Tu plan de ChatGPT» and
  «Tu plan de Claude» open.
- In any order. Boni Calendar's apps do not change.
- It was tried over 0.8.158 (release 83, the last one with a server). Over an older one it does all that releases 75, 77,
  78, 79, 81, 82 and 83 say under their own «Needs», in the same order.
- The databases do not change. Going back to 0.8.158 is possible and loses nothing.

Not verified: the chat with the owner's own data; a real phone; a real bank with accounts in two currencies; signing in
to ChatGPT; the owner's own server.

What it brings:
- **Whether the phone is connected to receive the notices is seen at a glance.** In Ajustes → Avisos of the phone, under
  «Recibir los avisos sin otra aplicación», «Conectado» has its own line, in green and with a dot; a connection that is
  cut, or a key that is refused, is in red. Before, it was one more grey line at the end of the explanation.
- **A draft says that it is not running yet.** «Abrir borrador» of a change Boni proposes says «Borrador abierto, sin
  publicar», and on the phone a line under the automation's name says which version is still running, with «Publicar»
  beside it. It opens the same screen as on the computer: what changes and what it will be able to do. On the phone an
  automation can now be published, and still not edited.
- **An account in another currency is told apart, in Ajustes → Bancos.** A bank may give one account in euros and one in
  dollars with the same number: the second now says its currency beside its name. If the bank's service gives both the same
  identifier, they are still two; before, only one was read. Each movement keeps its currency and is never added up as
  euros, now also in a table of money made in Boni that had no column for the currency.
- **The steps to connect a bank use the names of the form of Enable Banking**, with what to put in each of its boxes.
- **The links of «Tu plan de ChatGPT» and «Tu plan de Claude» open in the desktop app too.** In Ajustes → Modelos they did
  nothing there, «Abrir ChatGPT» among them, so signing in to ChatGPT was only possible from a browser. They open the
  system's browser now.
- **«Tu plan de ChatGPT» says before signing in which plans do:** Go, Plus and Pro, as OpenAI's help says; not the free one,
  and a work or university one may have it closed. And when OpenAI does not accept the sign-in, its own error code stays
  on the screen.
- **The chat answers about a full account.** «¿Puedes mostrar un gráfico con mis tareas pendientes?» ended in «Demasiado
  texto de vuelta para una petición» when there were many tasks with long notes. Now Boni counts by groups (by priority,
  by category, by month) without reading every record, and draws the chart. A request that is too big ends in an answer
  with what it found, not in an error.
- **Kimi gets stuck less.** OpenRouter shares its calls among dozens of companies, and one of them garbled what it asked
  Boni for, over and over. Boni now asks another one at once, leaves that one out, and understands most of what was garbled.

## 2027-01-01 (eighty-fourth) — Boni desktop 0.4.127 · Boni Android

What it brings is «Ajustes → Voz», to choose what hears you and the voice Boni speaks with, on the computer and on the
phone. It carries all of release 83 too, for who did not install it: calls that understand whole sentences again, test
calls that are kept for a week, the summary of a list that no longer fails for being long, and «Ejecutar» in sight.

Boni speaks with another voice, «Voz 2», until one is chosen; the one of before is «Voz 1». What hears you does not change
until you choose another.

Needs:
- **The server does not change since release 83**: it is 0.8.158. One that is still on 0.8.157 (release 82) goes straight to
  it, from «Ajustes → Servidor», also on the phone, with the owner's one-time code. «Voz» does not need it; the summary of
  a list does, and so does an assistant that reads the test calls.
- **Boni Android, 0.2.868**, from main, through Obtainium. Coming from release 82, it is also the one that understands whole
  sentences again. Then «Ajustes → Voz»: the one in use says so, and another is downloaded with its button: 488 MB for
  Parakeet Ultra, with 1.4 GB free while it comes, and 55 MB for TinyASR. Best with Wi-Fi.
- **To compare them**: one call of «Probar una llamada», in «Ajustes → Avisos», with each, answered with whole sentences.
  Its list says which one each call used and how he said it went.
- **Boni desktop, 0.4.127**, with «Actualizar» in «Ajustes → Escritorio»; 0.4.126 can be skipped. What is chosen on one
  device is not chosen on the other.
- In any order. Boni Calendar's apps do not change.
- Going back to the apps of release 83 is possible: they hear with Parakeet v3 and speak in the first voice, and where v3
  was deleted, or never downloaded, they ask to download it.

Not verified: a real phone, which is what says how long each one takes there and how well it hears in a call.

What it brings:
- **«Ajustes → Voz» lets you choose what hears you and the voice Boni speaks with**, on the computer and on the phone, each
  with its own choice. To understand you there are three, free and on the device: Parakeet Ultra, which understands best;
  Parakeet v3, the one until now; and TinyASR, much smaller and quicker, only in Spanish. To speak to you, ten voices, which can be heard before choosing.
- Boni now speaks with «Voz 2» until you choose another. What hears you does not change until you choose: what you had goes on.
  A new device gets Parakeet Ultra when you ask for the download.
- The list of test calls says which ones each call used, to compare them.

## 2027-01-01 (eighty-third) — server 0.8.158 · Boni desktop 0.4.126 · Boni Android

What it brings is, above all, a Boni that understands whole sentences again, in its calls, in «Hablar» and when dictating:
since release 81 some came out as nothing. Also test calls that are kept for a week, to find out why one went wrong, a
short summary of a list that no longer fails for being long, and «Ejecutar» in sight in the automations.

Needs:
- **The server, 0.8.158**, from «Ajustes → Servidor», also on the phone, or by asking an assistant for it, with the
  owner's one-time code. No copy by hand, because the piece copies the databases with the server stopped. It is the one
  with the summary of a list, which needs nothing else, and the one that an assistant reads the test calls from.
- **Boni Android, 0.2.864**, from main, through Obtainium: the calls that understand again, the test calls that are
  kept, and the notices' key found without closing Boni. Then one call of «Probar una llamada», in «Ajustes → Avisos»,
  answered with whole sentences; as it ends, its screen asks how it went.
- **Boni desktop, 0.4.126**, for «Hablar» and «Dictar» on the computer, with «Actualizar» in «Ajustes → Escritorio».
- In any order. With only one of the server and the phone, a test call goes on as before, and its log stays on the phone.
- An assistant that was connected from before may have to connect again to see `call_trials`.
- Boni Calendar's apps do not change.
- It was tried over 0.8.157 (release 82). Over an older one it does all that releases 75, 77, 78, 79, 81 and 82 say under
  their own «Needs», in the same order.
- The databases do not change. Going back to 0.8.157 is possible and loses nothing; but there, what was kept of the test
  calls does not delete itself after its week: it does when this version returns.

Not verified: a real phone, for the calls and for what is kept of them; a real morning's summary; the owner's own server
and data.

What it brings:
- **Boni Android finds the notices' key without a new start.** «Recibir los avisos sin otra aplicación», in «Ajustes →
  Avisos», appears as soon as the server has what it needs: the app asks as it opens that screen and as it is seen again.
  Before, it asked only as it started, and it had to be closed whole.
- A test call («Ajustes → Avisos → Probar una llamada») is now kept for a week, to find out why Boni did not understand or was
  slow: its sound stays on the phone, and what it understood and how long it took goes to the server too. As it ends, the
  screen asks how it went. Below, in the same section, there is the list, to hear each one, say how it went, send its sound and delete it.
- The sound of a test call leaves the phone only with its own «Enviar». A connected assistant reads the rest with `call_trials`,
  and a sound that was sent with `call_trial_sound`. All of it deletes itself after 7 days. Real calls are never kept.
- **Boni understands whole sentences again**, in its calls, in «Hablar» and when dictating: since release 81 some clear
  ones came out as nothing, and it asked for them to be said again. A breath or a knock still counts as nothing said.
- **«Ejecutar» is in sight.** In a published automation, «Ejecutar» is a button of its own at the top, the main one, on the
  computer as on the phone; it used to be inside «⋯», while «Probar» looked like the one to press.
- **«Probar» says what it is**: a plain button with a flask, and beside it «Sin probar · no avisa ni guarda» and, once it
  ends, «Prueba completada · no avisó ni guardó».
- **«Resumir» of a list no longer fails for being long.** The short summary of a list, as the morning's one of the tasks,
  says its items one by one and, when they do not all fit in a notice, starts by saying how many of how many («Solo 7 de
  60: …»). Before, the whole list had to fit in one line, so some mornings the automation stopped and others named only the
  first task. With nothing in the list there is no notice. Its order is the one of «Buscar» or «Ordenar».

## 2027-01-01 (eighty-second) — server 0.8.157 · Boni desktop 0.4.125 · Boni Android

What it brings is «Conexiones»: a service that answers by API, with its key, read at its hours into a table, without code. It
carries all of release 81 too, for who did not install it: the calls that answer sooner, the views of one's own on the
phone's home screen, and the chat with one's own ChatGPT plan.

Nothing is asked of any web, nor signed in to, until somebody does it there.

Needs:
- **The server, 0.8.157**, from «Ajustes → Servidor», also on the phone, or by asking an assistant for it, with the
  owner's one-time code. No copy by hand, because the piece copies the databases with the server stopped. Without it there
  is no «Conexiones» in any app, nor «Tu plan de ChatGPT».
- **Boni Android, 0.2.855**, from main, through Obtainium. Coming from release 80, it is also the one with the calls and the
  widget of 81: then two calls of «Probar una llamada», in «Ajustes → Avisos», and the second one's seconds are the good ones.
- **Boni desktop, 0.4.125**, with «Actualizar» in «Ajustes → Escritorio»; 0.4.124 can be skipped. One that was opened by an
  update from 0.4.121 or before is closed first with «Salir» in the tray's icon and opened again.
- **To try a connection**: «Ajustes → Conexiones → Conexión nueva», with the address the service gives for its data, which
  starts with https, and its key if it asks for one. It is made whole on the phone too; its steps are changed on the computer.
- In any order, and straight from release 79 or 80. Boni Calendar's apps do not change.
- It was tried over 0.8.155, the server of releases 79 and 80. Over an older one it does all that releases 75, 77, 78 and 79
  say under their own «Needs», in the same order.
- The databases do not change. Going back to 0.8.155 or 0.8.156 is possible: there, a connection with a key fails saying that
  its step is not valid and asks nothing of the web, and the key, kept sealed, serves again when this version returns. Of the
  ChatGPT plan, what release 81 says.

Not verified: a real service with a real key; signing in to ChatGPT with a real account; a real phone, for the calls and for
the widget's cards; the owner's own server and data.

What it brings:
- A new section, «Ajustes → Conexiones», adds a service that answers by API without touching any code: its address, its
  key if it asks for one, «Consultar» to see what it brings, which column each datum goes to, and how often. «Crear» makes
  the table and an ordinary automation that fills it, which opens in the editor like any other.
- A key is for one website only. Boni keeps it encrypted, sends it nowhere else and never shows it again; it can be changed
  or deleted in the same section, and a «Consultar una web» step can use it too.
- «Crear o modificar» no longer writes a row that is already as it would leave it, and an automation that saves many rows
  does not hold the server while it does.
- Inside the web app, the largest file, which held nearly everything the screens do, is now some forty smaller ones, each
  with its subject. It changes nothing on the screen.

## 2027-01-01 (eighty-first) — server 0.8.156 · Boni desktop 0.4.124 · Boni Android

What it brings is a call that answers sooner and no longer takes a breath or a knock for a word, the views of one's own on
the phone's home screen, and a chat that can answer with one's own ChatGPT plan.

Nothing changes by itself in the chat: until somebody signs in to ChatGPT, the same models as before answer.

Needs:
- **The server, 0.8.156**, from «Ajustes → Servidor», also on the phone, or by asking an assistant for it, with the
  owner's one-time code. No copy by hand, because the piece copies the databases with the server stopped. It is only
  for the ChatGPT plan: the other two things need none of it.
- **Boni Android, 0.2.853**, from main, through Obtainium: the calls and the widget. Then two calls of «Probar una llamada»,
  in «Ajustes → Avisos»: the first one also makes what the next ones keep, so the second one's seconds are the good ones. Its
  last screen says how long Boni took to answer, and in what.
- **Boni desktop, 0.4.124**, for «Dictar» and «Hablar» on the computer, with «Actualizar» in «Ajustes → Escritorio». One that
  was opened by an update from 0.4.121 or before is closed first with «Salir» in the tray's icon and opened again.
- **The ChatGPT plan, if it is wanted**: on the computer, «Ajustes → Modelos → Tu plan de ChatGPT → Continuar con ChatGPT».
  After saying yes at OpenAI, the browser opens a page that does not load, which is expected: its address is copied and pasted
  there. It is offered only to an account that keeps the server. Then its models are in the chat's choice of model.
- In any order, and straight from release 79 too. Boni Calendar's apps do not change.
- It was tried over 0.8.155 (release 79). Over an older one it does all that releases 75, 77, 78 and 79 say under their
  own «Needs», in the same order.
- The databases do not change. Going back to 0.8.155 is possible: there, the ChatGPT plan is not seen, and a conversation that
  had one of its models is answered by the account's, which may cost; the sign-in is kept for when this version returns.

Not verified: signing in to ChatGPT with a real account, and what OpenAI answers then; a real phone, both for how long a
call takes and for the widget's cards; the owner's own server and data.

What it brings:
- **Your own views on the phone's home screen** (task 418). The widget «Una lista de Boni» of a view drawn with one you
  built shows its cards, as the app draws them, instead of lines: those that fit, and «7 más». Touching a card opens its
  row. One already there changes by itself. While a card cannot be drawn, the lines are there as before.
- **Boni's calls answer sooner.** What Boni says in every call is kept on the phone, nothing else is made while it understands him, and a
  short answer is read in less time: on a computer slowed down six times, 1.7 seconds for each answer instead of 4.3. The end of a test call
  also says where the time went: waiting for him to finish, understanding him, and making the voice.
- **A noise is no longer heard as a word.** A breath or a knock could come out as «Yeah» or «Okay», and count as a yes, in a call, and
  with the app in Spanish in «Hablar» and «Dictar». It is nothing now.
- The chat can answer with your own ChatGPT plan: Ajustes → Modelos → «Tu plan de ChatGPT» → «Continuar con ChatGPT».
  Off until you sign in there; nothing to install. It spends the plan's limits, only for what you write in the chat, and
  counts 0 € in the month. Not proved yet with a real account.

## 2027-01-01 (eightieth) — Boni desktop 0.4.123 · Boni Android

What it brings is a Boni that hears better: a call hears the person from their first word and answers sooner, with a new
screen, and a short word said in Spanish («Sí», «Dime») is no longer written as one of another language, neither in a call
nor in «Dictar» or «Hablar».

Needs:
- **The server does not change**: it stays on 0.8.155 (release 79), and offers nothing new. One that is still on an older
  version goes to 0.8.155 first, as release 79 says.
- **Boni Android, 0.2.848**, from main, through Obtainium. It is the one with the calls. Then one call of «Probar una
  llamada», in «Ajustes → Avisos»: its last screen says how long Boni took to answer, on average.
- **Boni desktop, 0.4.123**, for «Dictar» and «Hablar» on the computer. Before pressing «Actualizar» in «Ajustes →
  Escritorio», close Boni with «Salir» in the tray's icon and open it, as an app that an update opened from 0.4.121 or
  before cannot ask for the password. If it came from 0.4.121 or before, do the same once more after installing.
- The short words need Boni's voice on the device, which «Hablar» downloads. Without it they are heard as before.
- Either app can go first, and both can come straight from release 78. Boni Calendar's apps do not change.

Not verified: a real phone, which is what the calls are for (how long it takes to hear and to speak, its echo, Bluetooth);
a bar with people talking loudly nearby still fails, and there the answer is touched.

What it brings:
- In a call, Boni hears you from your first word: the microphone was opened only after it had finished speaking, and a
  quick «Sí» was lost. You can also answer over its question, and it is quiet at once.
- It knows that you speak to it in Spanish: a «Sí» or a «Vale» on its own was often taken for another language. And it
  understands a yes, a no and «dime» as people say them («sí, me viene bien», «pues todavía no»).
- It answers sooner: about 0.7 seconds after a «Sí» in our tests on a computer, where it took 2.5. At the end of a test
  call, the phone says how long it took.
- The call's screen is new: the talk is written as it goes, with what Boni is hearing you say, over a wave that moves with
  your voice.
- Dictating and talking to Boni understand short words better: a lone «Sí», «Dime» or «Leche» was often written as a word of
  another language. It needs Boni's voice on the device, which «Hablar» downloads.

## 2026-12-31 (seventy-ninth) — server 0.8.155 · Boni desktop 0.4.122 · Boni Android

What it brings is, above all, the situations: what the person is doing («En el coche», «En clase»), told by the signs they
choose, and what follows from it: whether Boni may interrupt, automations that start by it, and a line in «Hoy». Also sample
tables to start from, views of one's own in the desktop's widget and in packages, and a Boni desktop that can update again
without being closed first.

Nothing sounds otherwise until a situation is made and «Mientras dura» is chosen in it. No phone tells anything until it is
added on it, and the chat is told of none until «El chat sabe qué estás haciendo» is turned on.

Needs:
- **First the server, 0.8.155**, from «Ajustes → Servidor», also on the phone, or by asking an assistant for it, with the
  owner's one-time code. No copy by hand, because the piece copies the databases with the server stopped.
- **Then Boni desktop, 0.4.122.** The one before cannot ask for the password if it was opened by an update: close it with
  «Salir» in the tray's icon, open it, and only then press «Actualizar» in «Ajustes → Escritorio». Once it is installed, close
  it and open it the same way one more time. It is the last time that this is needed.
- **Then Boni Android, 0.2.843**, from main, through Obtainium. It is the one that tells of the car and of places, and it asks
  for one more permission, «Dispositivos cercanos», when the first car is chosen. A situation by place needs «Permitir
  siempre» in the location's. It is updated together with the server: with only one of the two there are no situations.
- An app from before gets no notice without sound: it is in «Lo que no sonó».
- Boni Calendar's apps do not change.
- It was tried over 0.8.154 (release 78). Over an older one it does all that releases 75, 77 and 78 say under their own
  «Needs», in the same order.
- **The databases change by themselves**: the named places leave «Dónde has estado» for a list of the account. Going back to
  0.8.154 is possible, keeps the places, and a name changed there arrives here again. There, the situations are not seen
  and are back with this version; an automation that starts by one does not start, and one with «Empezar o acabar una situación» or
  «Llamar también durante» does not run.

Not verified: anything on a real phone (the car's Bluetooth, how long a place takes to be noticed, the battery, the notices
without sound); two updates in a row on a real desktop; the owner's own server and data.

What it brings:
- Nothing changes in the apps. Inside the assistant and the web app, the files that imported one another no longer do.
- Nothing changes in the apps. In the code, what is an automation or Boni's map is no longer called a «flow», and the
  server stops answering the empty list of flows it kept for the apps of before release 75.
- **After an update, Boni desktop can update again without being closed first.** The one that opened by itself after an
  update could not ask for the password: the download reached 100 % and it failed, until Boni was closed and opened. The
  update that brings this still leaves it so, once: Boni says it, and closing and opening it is enough.
- **Your own views in a package.** «Crear paquete» offers them, and the ones a chosen page uses go with it. Before you install one
  you see each view drawn, the code of its calculations and what its buttons change; then it is in «Tus vistas» with the
  package's name. One you already have is not made twice.
- Which automation a button starts never travels: you pick it. And no model or connected assistant is told of a view that came
  in a package, since somebody else wrote its words.
- **A view of yours on the desktop.** The «Vista guardada» widget of a tab that uses one of your own views shows its cards, with the
  cover, the stars and the bar, instead of a line per row. A press on a card opens it in Boni; the view's buttons are there,
  not in the widget.
- **Sample tables to start from.** An account with no table yet is offered three: tasks, expenses and books. One touch adds
  one, empty and ready: the tasks as a list with its box, the expenses with their form, the books with a board. After that it
  is an ordinary table, to change or delete. With tables of yours already, they are in «Crear» on the phone and at the
  bottom of «Mis datos» on the computer.
- A task just written in a list and ticked right away now leaves «Pendientes» at once, and a list with nothing in it says how
  to start instead of «Nada con estos filtros».
- Boni asks before it interrupts you. In Ajustes → Situaciones, each situation has «Mientras dura»: whether calls wait until
  it ends, become a notice or do not ring, and whether notices come without sound, wait or do not come. Until you choose,
  everything sounds as always.
- In Ajustes → Avisos, «No me interrumpas» holds everything for an hour or until a set time, and «Ahora sí» lets
  everything sound, also outside the hours of the calls or during an event. How many calls a day still holds.
- What waited comes together in one notice when the situation ends, or without sound after twelve hours. Nothing is lost:
  «Lo que no sonó», in the same place, keeps seven days of the notices and calls that did not interrupt you, and why.
- Three notices never wait, at most they come without sound: something of Boni that stopped working, a bank that asks for
  its permission again, and the spending that reaches its limit.
- In an automation, a «Preguntar» with «Llamada» has a new option, «Llamar también durante»: the situations in which it
  rings all the same.
- On the phone, the notices without sound have a channel of their own in Android's settings, «Avisos sin sonido».
- A situation can begin and end by more things than the car (Ajustes → Situaciones): being at a place, something going on in
  the calendars you choose, or some days between two hours. With several, choose whether one is enough or all are needed.
  What the phone notices is added on the phone; any of them is taken away from anywhere.
- To add a place, be there with Boni on the phone: «Poner nombre a donde estoy ahora». It works with «Dónde has estado» off,
  and then no point of where you have been is kept: the phone only tells your server that you arrived or left. Android has
  to have «Permitir siempre». No model sees the list of your places.
- «When I leave the office, if I go by car»: the trigger «Cuando empieza o acaba una situación» has «Solo si también está
  en curso», with another of your situations; one that ended up to half an hour ago counts too.
- A situation with something of the calendar cannot make Boni call you: others may write in a calendar. The editor says so.
- Your named places are no longer inside «Dónde has estado»: they are in Ajustes → Situaciones → «Sitios», to rename or
  forget. When you delete a stretch, Boni asks which of the places you were at then to forget too.
- A situation that begins more than six times in an hour starts nothing until the next hour, and says so.
- Boni can start something when you get in the car, such as calling you. In Boni on the phone, Ajustes → Situaciones →
  «Nueva situación»: give it a name («En el coche») and choose your car among the paired Bluetooth devices. Android asks
  whether Boni may see «Dispositivos cercanos», only then. Which device it is stays on the phone.
- You can also begin and end a situation by hand, on the phone or the computer: «Empezar», until you end it or until an
  hour. If Boni takes you for being in the car and you are not, «No es así» ends it until the phone disconnects and connects again.
- Boni does not keep a history of your situations: a run forgets after 30 days, or when you delete the situation, that one began it.
- In an automation, the new trigger «Cuando empieza o acaba una situación» starts the first time of each day, on the days
  and between the hours you choose. With «Preguntar» by «Llamada», Boni calls you as you set off and asks aloud. If you are
  out of the car already, you get the notice instead. A phone that turns on «No molestar» while driving does not ring.
- The app now asks Android for one more permission (Bluetooth). It never looks for devices nor connects to any.
- «Hoy», and Inicio on the phone, says what Boni takes you to be doing and since when, only while something goes on, with
  «No es así» to correct it, or «Acabar» when you began it yourself.
- After four calls in a row put off, or not taken, during the same situation, Boni proposes in the Bandeja to wait for its
  end or to leave a notice instead. Nothing changes until your «Sí», which is then a rule you see and change in Ajustes →
  Situaciones. After three «No es así» it proposes to review what tells of that situation. It stops with «Aprender».
- An automation can begin or end one of your situations, for some hours or until something ends it («Empezar o acabar una
  situación»). What you say yourself always counts first. It is refused when something from outside (a mail, a web, a file,
  an assistant, somebody else's change) had a say in the run, and nothing that comes of it makes the phone ring.
- Ajustes → Privacidad → «El chat sabe qué estás haciendo», off until you turn it on: the model is told the name of what
  goes on and since when, never what tells of it or where, and answers in a sentence or two if you are driving or in class.

## 2026-12-31 (seventy-eighth) — server 0.8.154 · Boni desktop 0.4.121 · Boni Calendar desktop 0.8.47 · Boni Android · Boni Calendar Android

What it brings is, above all, a chat that looks at the data before it answers; views of one's own, built by asking Boni for
them, that calculate and have buttons; pages the chat rearranges; money, quick forms and charts in any collection, whatever
it is called; what can be marked done, chosen by the person; and Boni's calls, no longer mute, with a new screen.

**The chat is another one from this version on.** It reads what it needs and then answers, instead of deciding the answer
first. What is lost with it, said beside its switch too: what is written in the user's own data can influence what the
model does next. What may be done without asking follows the same rules as before. The one of always comes back in
«Ajustes → Modelos → Chat».

Needs:
- **First the server, 0.8.154**, from «Ajustes → Servidor», also on the phone, or by asking an assistant for it, with the
  owner's one-time code. No copy by hand, because the piece copies the databases with the server stopped.
- **Then Boni's apps, on every device**: Boni desktop 0.4.121, with «Actualizar» in «Ajustes → Escritorio», and Boni Android
  0.2.834, from main, through Obtainium. An app from before does not show a tab or a page that uses a view of one's own,
  and its chart editor knows only the money's. The calls' new screen, and their voice on the loudspeaker, are the phone's app.
- Boni Calendar's apps, desktop 0.8.47 and Android 0.1.328, are for choosing what is marked done, and wait for nothing.
- The calculations of a view need the code box the automations' «Código» uses. Without it the view is shown without them.
- It was tried over 0.8.153 (release 77). Over an older one it does all that releases 75 and 77 say under their own «Needs»,
  in the same order.
- **The databases do not change.** Going back to 0.8.153 is possible and loses no record. There, the tabs with a view of one's
  own, the quick forms and the charts of other collections are not shown, and are back with this version. Two cautions
  while on it: changing how one of those collections looks (a tab, a column's width) takes its hidden tabs out, though the
  views stay in «Tus vistas»; and «Apuntar gasto» is in the «+» again where it was switched off.

Not verified: a real phone (the calls above all: how loud, the change between the ear and the loudspeaker, real noise; and
the charts' widgets); a view's button that starts an automation, outside its tests; a bank's feed on a collection that is
not the first Boni's; the new chat on the owner's own data; the owner's own server.

What it brings:
- What waits in the Bandeja follows the rules of the row it would become: if one of your rules keeps such a row from the
  models, its proposal, title included, is not told to a connected assistant, to the conversation, to the readers of your
  mail or to the reviewer of instructions. The assistant that proposed a new row goes on seeing its own, and your Bandeja shows
  them all.
- **Ask Boni to rearrange a page.** "Turn that number into a chart, put it beside the table and take the list off": the
  chat now changes, moves and removes the blocks a page already has (before, it could only add at the end), and leaves
  the rest as it was. One «Deshacer» takes the whole request back.
- **It also leaves buttons**: one that adds, changes or deletes a record of a collection, or opens another page. A
  connected assistant can do all of this too. Buttons that start an automation are still added by hand, on the page.
- A call of Boni's is no longer mute once it is answered. It is heard on the loudspeaker (at the ear while the phone is
  there; a headset, the car and «Altavoz» stay as they are), it stops listening when there is only noise, and a «sí» alone
  is taken sooner, also when talking with Boni in the app.
- What Boni says in the call can be read on its screen, and when it cannot go on the screen says why. With the phone locked,
  neither the question nor the answer is shown.
- «Probar una llamada», in Ajustes › Avisos, is always there once the calls are on, also while something is missing.
- An assistant asked about some days, or about when you are free, places each event at the day and hour it is where you are,
  also when you keep a field of that collection from it and the event has a time zone of its own, lasts past midnight or
  takes several days. Before, it was told the hour of the other zone, and could take an hour for free that was not.
- What no calendar shows (it is in a collection inside another, or the calendar's condition leaves it out) now appears when
  an assistant, or Boni in the chat, is asked about some days.
- **Your own views, by asking Boni for them.** "Make me a view of my books with the cover, the rating in stars and a bar
  of the pages read": Boni draws it in the conversation with your real rows, and nothing is saved until you press «Guardar
  vista». It becomes a tab of that collection.
- **A view is not tied to a collection.** It has slots («Portada», «Nota») that each place fills with its own columns, so
  "put my games the same way" uses the one you have. It is also among the layouts of any collection and of a page's table,
  under «Tus vistas»; «Huecos» changes which column fills each slot.
- To change one, ask for it: «Guardar cambios» changes it wherever it is used, and says in how many places; «Guardar como
  otra» leaves the first as it was. Boni draws only with its own pieces (image, stars, bar, values, text): what it has
  none for, it says. Seeing where each is used, going back to an earlier one and deleting them come next.
- A tab the chat adds to a collection goes beside its table: before, on a collection with no tabs of its own, it took the
  table's place.
- Your money goes in the collection you give «Dinero» to, whatever it is called: a quick expense, the money charts, the
  bank and closing a month work there. Before, only one created as «Movimiento» had any of it.
- The expense form asks only for what that collection has a column for. With several collections of money, you choose
  which one in Ajustes → Bancos, «Dónde va tu dinero». What you have stays as it is, with the same figures.
- What can be marked done is yours to choose, in any collection and from an empty account. In a calendar's properties
  («Marcar como hecho») and on the collection's page in Boni (the tag «Tareas»): which checkbox marks it, or a new one made
  there; whether everything in it is something to do or only some of it; and whether a done one is struck through, dimmed
  or left as it is. What you do not choose stays as it was.
- «Añadir calendario» also offers a collection whose day is not chosen yet: with several dates it asks which.
- Ajustes › Correo with no collection yet says where they are made and goes there, instead of a list with nothing to mark.
- With two list views that tick by different boxes, choosing «Hechas» in the second one works at once.
- **A call of Boni's has a new screen on the phone.** A circle says whose turn it is: full while Boni speaks, hollow while it
  listens, and it moves with the voice. «Sí», «No» or the options of the question can be touched instead of said, which
  is what to do where there is noise; the screen says so when it does not hear well. «Altavoz» and «Colgar» are always in
  sight, also with the phone on its side. To try it: Ajustes → Avisos, «Probar una llamada».
- **«Tus vistas»: the views you built, in one place.** Open it from «Buscar», from «Ver todas» under your views in any layout
  list, or by asking Boni. Each says where it is used, and a press takes you there.
- **Go back to an earlier drawing.** Each view keeps the ones it had: look at one with your real rows, and «Volver a esta»
  brings it back wherever the view is used.
- **«Solo aquí».** When a view is used in several places, a change can stay in one: «Cambiar en los 3» or «Solo en Libros» in the
  conversation, and «Solo aquí» under «Huecos».
- A view can be renamed and deleted there. It goes to the Papelera and, brought back, returns to the places that had it.
- An assistant you connect (Claude) reads your views and can use one in a tab or a page. It does not make, change or delete any.
- What is shared between two accounts opens in Boni's desktop and Android apps too. Since the seventy-fifth it only did in
  the browser: in the apps «Compartido contigo» did not come out and «Compartir…» could not save.
- **The chat looks at your data before it answers**: it asks for what it needs, sees it, looks again when it found nothing,
  and then answers, with the words painted as they come. In return, what is written in your own data can influence what it
  does next; what you close to the AI stays closed, a mail is still not read by the model that acts, and what asked for
  your «Sí» still does. Ajustes → Modelos → «Chat» turns it off, and the chat is then as before.
- **The chat answers sooner with models of OpenRouter that think a lot.** Boni now asks them to think less before they
  answer: with Kimi K3.1 Pro, an invented conversation of 20 to 30 seconds a message took 3 to 7, and cost less from the
  second message on. A model that hardly thought may not change.
- **«Apúntamelo como tarea», about a mail, no longer fails** when the sender's name comes with the address beside it.
- A saved chart can be of any collection: «Nueva gráfica» asks first which one, then what to show of its columns. It goes on
  Inicio, on any page and in the desktop's and the phone's widgets, and touching a point opens the rows it counts.
- Your charts stay as they were; the money's are still there, as «Gastos e ingresos». A new account starts with none.
- Any collection can have its form in the «+»: in its page, «Formulario rápido» puts it there, with the name you give it
  and the columns it asks for. It is also what a shortcut, a page's button and the desktop's tray open.
- «Apuntar gasto» stays where you had it. A new account starts with nothing there until it chooses.
- **A view can work things out.** Ask Boni for «the days left» or «how many evenings to finish it» in a view of yours: it writes
  a small calculation, shows it with your real rows and its code, and you save it. It only sees the row it is drawn on.
- **Buttons inside a view.** «+10 páginas», «Leído hoy»: a press changes that row, with «Deshacer».
- **And buttons that start an automation.** «Preparar la visita» on a card starts it with that row, as the row's menu does. You
  pick which one in «Huecos»; Boni never picks it for you.

## 2026-12-31 (seventy-seventh) — server 0.8.153 · Boni desktop 0.4.120 · Boni Calendar desktop 0.8.46 · Boni Android · Boni Calendar Android

What it brings is, above all, a chat that answers sooner with the models that think a lot, and that says that it did not find
something instead of ending in an error; a month closed with the bank by talking; web pages read from the chat and from an
automation; any collection with a box seen as a list that is ticked; and a leak closed.

**The leak, there since release 41 (0.8.117):** with a calendar split by the records of a collection closed to the AI models,
an assistant connected to Boni, or the chat's model, was told the titles of those records when it asked for the calendars.
Titles alone, nothing else of them, and only with a calendar split that way. The server closes it by itself. A conversation
from before keeps what was said in it.

Needs:
- **First the server, 0.8.153**, from «Ajustes → Servidor», also on the phone, or by asking an assistant for it, with the
  owner's one-time code. No copy by hand, because the piece copies the databases with the server stopped.
- **Then Boni's apps, on every device**: Boni desktop 0.4.120, with «Actualizar» in «Ajustes → Escritorio», and Boni Android
  0.2.812, from main, through Obtainium. An app from before does not show a page with a list that goes by a box, nor that
  view, so none should be made until they are all updated.
- The update of Boni desktop that brings the mended password's window still uses the old one. If it says that no password was
  written and none was asked for, close Boni, open it and press «Actualizar» again.
- Boni Calendar's apps, desktop 0.8.46 and Android 0.1.326, are for the quick create, and wait for nothing.
- It was tried over 0.8.152 (release 76). Over an older one it does all that release 75 says under its own «Needs», in the
  same order.
- **The databases do not change.** Going back to 0.8.152 is possible and loses nothing written. There, a view that goes by a
  box is not shown until this version is back, an automation with «Preparar respuesta» or «El texto de una página» does not
  run, and the leak is open again.
- The decisions on mail of «Revisar instrucciones» may be read by another model than before, the one of «Lectura» in
  «Modelos»: look there at which one it is.

Not verified: the password's window on a real desktop that refuses it; a real phone; an assistant connected to a real server
asking when its owner is free; the chat's lower effort with every model of the catalogue; the owner's own server and data.

What it brings:
- Boni open in two windows, or on two devices, looks the same in both when you go back to one: a view added, a width or
  a hidden property changed in the other is there, without loading the page again.
- A value added to a list («Valores» of a column) from two windows at once is kept in both: before, the second one could
  take the first one's out.
- «Compartir», «Mover a…» and any other window opened from the right button's menu give the keyboard back, once closed,
  to what had it.
- What is typed for a new event, in Boni Calendar's quick create, is understood in more of the ways people write it, and
  no longer as something else:
  - «cena esta noche a las 9» is at 21:00 (it was 9:00 in the morning), and so are «mañana por la tarde a las 5» and
    «a las 9 p. m.»;
  - «reunión mañana, a las 9», with its comma, is tomorrow (it was today);
  - «a las 9 y diez» is 9:10, «las 12 de la mañana» is noon and «las 12 de la noche» is the end of that day, not its
    start;
  - «mesa para 4 a las 21:00» starts at 21:00 (it was from 4:00 to 21:00), and «viaje al mar» is no Tuesday;
  - «el 28/12», «para el lunes» or «el lunes que viene» leave no loose word in the title.
- In a day's cell of Boni, «el 3 de marzo» and «el lunes que viene» are read too. An amount written in a cell with the
  sign in the middle («12€50») is refused instead of being saved as 1250.
- Faults found by using 75 whole, where two of its new things meet:
  - An expense, or any form, half filled over a collection, a row or «Hoy» is still there when the session was closed from
    another device and the same account signs in again: it was lost.
  - The Bandeja counts an event with its own time zone at the hour it is here: what is already in the calendar, what
    overlaps and the free hour it suggests were worked out with the hour of there. A proposed event with a zone says the
    hour of here too, as Boni Calendar draws it.
  - Somebody you share Movimientos with is asked Gasto or Ingreso when they add one: what they spent came in as income.
  - A zone given in a table to an all-day event that repeats is saved in that event too, also with «Solo este evento».
  - An event that repeats in one row, opened from «Hoy», is changed on today's day, not on its first.
  - A mail that is only HTML no longer starts with its «<!doctype …>» line as text.
  - A chat step with a condition says that the part of the server that works them out is not answering, not «engine-other».
- **The chat no longer stops when it names something it only proposed.** Ask it to note down something from a mail or a
  web page: the card waits in the Bandeja as before, and the answer that says the task's name now comes too. It used to
  end in an error with the card already there.
- Automations: the «Modelo» chosen in the «Revisora» of «Revisar instrucciones» is the one that reviews. Before, the step
  offered it and the review went on with the account's.
- When an assistant tries an automation whose «Código» or «Agente» would ask before saving, the test says how many changes
  it would ask about. Before, it said none.
- The tests of automations that were noted and never written are written, and each rule says what it still lacks.
- **A month is closed by talking with Boni.** «Cierra noviembre», or the button «Cerrar noviembre» of Ajustes → Bancos:
  Boni enters what the bank gave after his «Sí», asks what it does not know (the category, how an expense is split, what
  an income pays back, which movement a doubtful line is), closes what is complete and says what is left and who owes
  him. «Deshacer» takes it all back. A statement dropped in the chat counts too.
- With his money kept from the AI models, it is not offered.
- What was left of the faults of 75:
  - An event that repeats in one row, opened from the widget of «Hoy» on the computer or the phone: «Solo este evento» is
    that day, not the first of them.
  - The Bandeja counts such an event on each of its days: what is already in the calendar, what overlaps and the free hour
    it suggests knew only of the first one.
  - Somebody you share Movimientos with is asked Gasto or Ingreso also when they fill in the amount of one that had none.
- Renaming, moving or deleting a collection, taking a column out, moving a record, deleting a page and asking for the mail
  now run inside the server by the same action Boni uses. Nothing changes in the apps.
- A window left open that still showed a deleted collection could change another one made later with the same name (its
  notes in the sidebar, what it can do). It no longer can.
- **Boni reads a web page whole when you ask** (D-154): write its address in the chat with what you want to know («¿qué
  dice https://… de los plazos?») and it answers from what the page says, with which page it read. It only reads: it does
  not click, sign in nor fill anything, and it only opens addresses you have written, never one from a mail, a page or a
  model. A page that is only put together in a browser cannot be read, and it says so.
- Ajustes › Privacidad: «Buscar en internet desde el chat» is now «Salir a internet desde el chat», for both searching
  and reading a page. Reading needs no OpenRouter key.
- In a very long note, putting the cursor on a mention (`[[…]]`) or taking it away no longer holds the writing for an
  instant: the app worked out the look of the whole note each time.
- **An automation can prepare the answer to a mail** (D-157): the new step «Preparar respuesta», in one that starts with
  «Llega un correo». You write what to answer once, and each mail that gets to the step leaves its answer on a card in the
  Bandeja, which says which automation prepared it. You read it, correct it and leave it in your drafts: Boni sends
  nothing. «Probar» shows the answer and leaves nothing. At most 20 a day among all your automations.
- «Llega un correo» can now be added from the editor's panel, and «Pedir a Boni» knows it, when a mailbox is connected.
- Boni Calendar's quick create understands how long something lasts in words («correr a las 9 media hora», «una hora y
  cuarto», «tres cuartos de hora») and several days at once: «viaje del 28/12 al 3/1», «congreso del 3 al 5 de marzo» or
  «del lunes al viernes» make one event of all those days, over the year's end too.
- What could mean two things stays in the title instead of being guessed: «clase de lunes a viernes» was made next
  Monday, and «beber agua cada 2h a las 9» lasted two hours.
- A duration's cell in Boni takes «media hora», «una hora» and «1 hora y 20 minutos» too.
- When the server fails or refuses, Boni says so in words. In many places it showed the server's own code («server»,
  «http_500») or a piece of what a proxy had answered.
- A chart, shortcut or widget that was saved or deleted while its list could not be read again no longer says it failed:
  pressing again made a second one, and a deleted chart came back to the screen.
- **An automation can read a web page** (D-165): «Consultar una web» has «Qué trae», with «El texto de una página» beside the
  data of before. It gives one row with the page's title and its text. Put an «Extraer» after it to take what you want
  from it, such as a deadline or a price: of a page it reads the first 20,000 letters (4,000 of any other text), and says
  so when the page was longer. A page that is only put together in a browser cannot be read, and the step says it.
- **When Boni finds nothing, it says so.** Ask it to note down what a mail asks for when the mail asks for nothing: it used
  to end in an error, or in «Hecho», and now it says that it found nothing and did nothing. Naming a field left empty, as
  the date of a task without one, no longer stops the chat either.
- **«Revisar instrucciones» reviews with the model of «Lectura».** Until now its step «Revisora», left on «El de la
  cuenta», went on with the reviewer the server brings even after «De la cuenta · Lectura» was changed in «Modelos», so
  the decisions on mail went to a model the account had not chosen. A reviewer the account chose before, another than its
  reader, stays. **From this release those decisions may be read by another model than before**: the one of «Lectura».
- The step and the map name the model that really reviews.
- «Publicar» stops, and says which step, when the «Modelo» of one of Boni's pieces («Lectora», «Decisora»,
  «Rellenadora», «Revisora») can no longer be used, as it did for the other AI steps. What is already published keeps
  its own, also when an update brings a new drawing of Boni's.
- With a calendar split by the records of another collection (one calendar for each), a connected assistant that asked for
  the calendars, and the model of the chat when you asked Boni for them, were told the titles of those records, also with that
  collection closed to them. Now they are told only of the ones they may read, also in a conversation that had named one
  before you closed it. Boni Calendar shows you all of them, as before.
- **Asking to delete or change something that does not exist says that it was not found.** It used to end in a general
  error, and now it ends there, with nothing changed by mistake. When the answer takes for done what found nothing to
  change, Boni adds that it did not find it.
- «Hoy» always has the tasks of today and the overdue ones, also of a collection that is not added to Boni Calendar: any with
  a day and a done box. They are in Inicio, in both widgets and in the notice of what was left undone, and they are ticked and
  put on today as the others. The week of Boni Calendar stays as it was.
- Nothing changes in the apps. Inside the server, 43 files that imported one another are now 6, and a test keeps new
  circles out.
- Nothing changes in the apps. The lists of words that the server and the apps share are written once, so a new one can no
  longer be known by the server and dropped by the app without a word.
- **Any collection with a checkbox column can be seen as a list that is ticked**, on the computer too: add a view, choose
  «Lista», and the box is before each name. Ticking it marks the row as done, with «Deshacer», and «Pendientes»,
  «Hechas» and «Todas» say what the list shows. The table stays as it was, and it is still what opens.
- With several checkbox columns, «Casilla» in the view's settings says which one the list goes by, or «Ninguna». The
  phone follows it in that view.
- Lists made before stay as they were, on the computer and on the phone, until a box is chosen for them.
- Such a view as a widget shows what its list opens on: with a box, what is to do.
- Boni and the assistants can choose the box of a list too («box» of a view).
- An assistant connected to Boni (Claude, for example) can be asked «¿cuándo estoy libre el jueves?». It is told the free
  hours, between the hours and on the days you chose in «Cuándo estás libre», and nothing about your events.
- It counts only the collections that assistant may read. What you keep from it and your external calendars are not
  counted, and it is always told so: before giving somebody an hour, look at «Cuándo estás libre» in «Hoy», which counts
  everything.
- **«Actualizar» in Boni desktop asks for the password again when its window could not show.** Some desktops cannot open
  it while another program has a menu open or holds the keyboard, and Boni said that the password had not been typed. Now
  it asks again by itself, says what happened (with a system notice if Boni is behind another program), and trying again
  does not download the packages twice. It helps from this version on: the update that brings it still uses the old one.
- **The chat answers sooner with models of OpenRouter that think a lot.** Boni now asks them to think less before they
  answer: with Kimi K3.1 Pro, an invented conversation of 20 to 30 seconds a message took 3 to 7, and cost less from the
  second message on. A model that hardly thought may not change.
- **«Apúntamelo como tarea», about a mail, no longer fails** when the sender's name comes with the address beside it.

## 2026-12-31 (seventy-sixth) — server 0.8.152 · Boni desktop 0.4.119 · Boni Android

What it brings is three faults of the chat mended, found in 0.8.151 the day it was installed: a count by a done box that could
say 0, «Ponme al día» that could stop half way, and a new collection made without its first record. And one thing new, off
until its owner turns it on: Boni can call the phone at an hour and ask something aloud.

Needs:
- **The server, 0.8.152, is what mends the chat, and may go alone.** From «Ajustes → Servidor», also on the phone, or by
  asking an assistant for it, with the owner's one-time code. No copy by hand, because the piece copies the databases with
  the server stopped.
- It was tried over 0.8.151 (release 75). Over an older one it does all that release 75 says under its own «Needs», in the
  same order.
- For the calls, after the server: Boni Android 0.2.786, from main, through Obtainium. Boni desktop 0.4.119, with
  «Actualizar» in «Ajustes → Escritorio», lets a step ask by «Llamada». Until then nothing of the calls is shown.
- Boni Calendar's apps do not need to change.
- **The databases do not change.** Going back to 0.8.151 is possible at any time and loses nothing; there, an automation with
  «Llamada» in one of its steps does not run, and says that it has errors, until this version is back.
- A count the chat gave with 0.8.150 or 0.8.151 may have been wrong, so ask it again. Nothing was written because of it; only
  a new collection may have been left without the record asked for with it.

Not verified: a call on a real phone (that it rings asleep, the microphone, how it sounds, the screen over the lock); the
owner's own server and data; the chat with other models than the two it was tried with (Haiku 5.5 and DeepSeek V4.1 Flash),
over invented data.

What it brings:
- Boni can call you on the phone at an hour you set and ask you something aloud: tick «Llamada» in «Por dónde» of a
  «Preguntar» step whose automation starts by «Programada». You answer by talking, also with the phone locked, and what
  you answer goes on in the automation as if you had written it. It uses no phone line and no model, so it costs nothing.
- It comes switched off: turn it on in Boni on the phone, in Ajustes › Avisos, where it says what the phone still needs
  and lets you try a call. There you also choose the hours (9:00 to 21:00 at first), how many a day (three) and the time
  between two (one hour). It never rings during an event of your calendar, in another call or with the phone on silent:
  it leaves you a notice instead. Three in a row not answered turn that automation off, and it says so.
- With the phone locked anyone may have answered, so what is said then is never written by itself: it waits in the
  Bandeja for you to accept it. «No me llames más para esto», in the call itself, turns off the automation that calls.
- The chat counts right again by a checkbox. Asked «¿Cuántas tareas tengo?», since release 74 it could say 0 pending with
  some pending, when its plan said «not ticked» in another way. Every way now means the same, in the chat and in what a
  connected assistant asks, and a condition that cannot be understood is never answered with «none».
- «Ponme al día» no longer stops half way for how the chat wrote «the next seven days».
- «Crea una colección Libros y añade…» makes the collection and saves the first record in it: it could stop after making
  it.

## 2026-12-31 (seventy-fifth) — server 0.8.151 · Boni desktop 0.4.118 · Boni Calendar desktop 0.8.45 · Boni Android · Boni Calendar Android

What it brings is, above all, that an event can have its own time zone and one day of a repeated event is changed by itself,
that Boni dictates and talks, searches the internet and prepares the answer to a mail, that the phone can receive the notices
without another application, that the bank's movements can come in by themselves, and that a collection can be shared.
All that reaches outside or listens is off, or does nothing, until its owner turns it on.

Needs:
- In this order: the server, Boni's desktop app, Boni Calendar's on the computer, and on the phone Boni and Boni Calendar, all
  on the same day.
- **It goes over 0.8.149 (release 73) and over 0.8.150 (release 74)**: both were tried. Whoever has 73 does not install 74 first.
- The server, 0.8.151. From «Ajustes → Servidor», also on the phone, or by asking an assistant for it, with the owner's
  one-time code. No copy by hand, because the piece copies the databases with the server stopped.
- **The databases gain columns and a table, and lose nothing**: three steps in each account's store and three in the accounts'.
  Cut halfway they were done whole at the next start.
- Its first start leaves every automation in the present format: one that had gone back to the old one is again its
  automation, with its switch as it was. Over 73 it also puts right those that read a list as nothing (release 74).
- Boni desktop 0.4.118 and Boni Calendar desktop 0.8.45, after the server, with one button: «Actualizar», in Boni's «Ajustes →
  Escritorio». An AppImage goes on being replaced by hand.
- Boni Android 0.2.783 and Boni Calendar Android 0.1.305, from main, through Obtainium.
- With an older server the new apps go on as until now: what is new says that the server has to be updated, or is not there.
- What needs something more on the server, and only for whoever wants it: the notices without another application (two settings),
  the owner's Claude plan in the chat (a container and a sign-in) and the bank (four steps on its screen). Nothing else waits
  for them.
- **The history's old form is emptied by itself** some days after the move of release 64, whatever version runs. It was tried
  with this one, cut halfway too: nothing changes in what is seen, and from then on no release before 64 can be put back.
- **Going back to 0.8.149 or 0.8.150 is possible at any time**, and nothing written is lost. What changes while it runs
  is this:
  - **everything shared is closed**: the other person reaches nothing, and it is open again with this one. What they had
    written stays, under their name in the history;
  - each collection keeps the level for the AI that it had, but a new one is born visible to it, though «Todas las colecciones»
    says another thing; with this one it is again as all;
  - the reminders chosen for all the calendars are not sent; an account that did not keep the server sees its update again;
  - what was deleted stays deleted, and the «Papelera» does not list the automations and collections.
- Before putting an older app back, let it send what waits. On Android an older app needs this one uninstalled, and what
  waited goes with it.

Not verified: the apps on a real phone, with the notices of its own connection, «Oye Boni» and the voice; a real bank; the
owner's Claude plan, which needs their sign-in; two people on two devices over a private network; the owner's own store,
mail and disk. With a real model, for lack of credit: half of the cases of the automations it writes, the suggestions that
learn from corrections but for one case, «cuándo estoy libre» asked in the chat, the reading of what is on the screen, and
the whole evaluation of the planner and of the reader. The conversation, the search, the web a mail asks for and the answers
to mails were tried and hold.

What it brings:
- Boni Calendar: an event can have its own time zone, as a flight the one of the place it leaves from. In its detail, press
  the zone beside «Todo el día» and search for the city: the hour you see is that place's from then on.
  - The calendar puts it at the moment it is for you and adds the hour there («18:00 en Nueva York»): in the week, in the
    phone's list and in its reminder. Its detail says both.
  - It stays when the event repeats, goes to another calendar, is changed by its invitation or your own zone changes, and
    it goes in the account's copy, in the column «Zona horaria».
- Deleting or changing one day of a repeated event in Boni asks which ones it is for, as Boni Calendar does: only this
  one, this and the following, or all. From a table, its page, «Hoy» and the phone, with several chosen, and without a
  connection. One «Deshacer» brings back exactly what went.
- Boni Calendar: undoing a change to «Solo este evento» brings it back to its day also when another day of the series had
  been changed before. Until now it could vanish, in the calendars that keep a series as one record. Undo also takes back
  a second label put on an event.
- The phone receives Boni's notices, and Boni Calendar's, without the ntfy app and without going through Google: Boni keeps
  a connection of its own in the background, also after the phone restarts. Ajustes → Avisos → «Recibir los avisos sin otra
  aplicación» turns it on and says whether it is connected. Android shows a fixed, silent notification while it is on.
- What the server's machine says when something of it stops can reach the same place, also with Boni's server stopped.
- With the ntfy app installed nothing changes until the switch is turned on. Keep that app until a night or two with the
  new way have gone well: battery and delivery with the phone asleep can only be seen on a real phone.
- The microphone in Boni's bar, on the computer and on the phone: press it, talk, and what you say is written in the box at
  each pause. Correct it if you want and send it yourself. The same button, Enter or Escape ends it.
- Your own computer or phone turns the voice into text, at no cost: no sound is kept or leaves it. The first time it offers
  a download of 488 MB (670 MB on the disk), which goes on from where it was if it is cut.
- The microphone is open only while its button is lit. It closes by itself when you leave the conversation, hide Boni or
  say nothing for 30 seconds.
- Talk with Boni: with the box empty, the send button is «Hablar». Say what you want, stop, and it goes by itself; Boni
  answers aloud. Speak over it, say «Para» or press «Callar» and it is quiet. It is the same conversation, with the same
  permissions: a confirmation is still a touch on the screen, never a word.
- Boni's voice is your own device's too, at no cost and with no sound sent anywhere: a download of 129 MB more.
- «Oye Boni», on Android: say it and Boni opens and listens, from what you say right after it. It is off until you turn it
  on in Ajustes → Privacidad, and Android asks you to choose Boni as the phone's assistant, in place of the one you have.
- Your phone listens for that phrase alone: what sounds before it is not kept, not turned into words and not sent. A
  notice is there all the time it listens, with «Apagar»; with the phone locked, it asks you to unlock it first, and you talk
  after that.
- Ask Boni something that is not in your data («¿a qué hora cierra la biblioteca?») and it searches the internet: the answer
  comes with its pages under it, and one opens with a tap. Your own words go out at once; when Boni has to write the
  phrase, you see it whole first, can correct it, and nothing goes out without your yes. The search gets that phrase and
  the date, nothing else of yours.
- It uses your OpenRouter key, one or two cents of a dollar a question, thirty a day at most. «Ajustes → Privacidad» has its
  switch, with today's searches and their cost; «Modelos» counts them in the month and its budget.
- Automations have a new step, «Consultar una web»: at its hour, or when you run it, it reads an address you wrote and gives
  what the site answers as rows (JSON, CSV or text) for the steps after it. The day can go in the address. You allow each
  address once, by hand, and «Publicar» says which sites it asks. Nothing of your data goes in the request.
- «Ajustes → Privacidad» has a switch for all of them, with the sites each automation asks.
- A mail has «Preparar respuesta»: say what you want to answer («el jueves me va bien») and Boni writes it. The card shows
  whom it goes to and the whole text, which you can correct; «Dejar en Borradores» puts it in the drafts of your mailbox,
  inside the conversation, and you send it from your mail. Boni sends nothing. In the chat, «contéstale que…» gives the
  same card.
- It goes only to whoever sent that mail. The card says when nobody has proved who that was, when the mail asked to be
  answered at another address, and which addresses in the text neither you nor the mail had given. What Boni does not know
  is left as a gap for you to fill, and it takes nothing from the rest of your data.
- **A mail that asks for something you do in a website of yours brings a button that opens it.** Tell Boni once, with its
  address («Las guardias las apunto en https://guardias.example.org»), and say «Sí» to its card: it stays in «Memoria»,
  under «Hechos», where you can correct it or take it out. When a mail asks for something done there, its card in the Bandeja has «Abrir
  guardias.example.org».
  - The address is always the one you told Boni, never one in the mail: a link in a mail can be a trap. The model that reads
    your mail is not given the address either, only what you said of the website.
  - Boni now always asks before remembering something with a web address in it, also when they are your words: they may come
    from a mail you pasted.
  - A website you had told Boni of before counts once you save it again in «Memoria».
  - Only for mails read from now on; «Volver a leer» brings it to one already read.
  - How well it chooses with a real model is still to be measured.
- **A mail that arrives just as Boni looks at a mailbox for the first time is no longer missed.** It happened only with
  mail servers that do not say where the mailbox ends.
- **Your bank's movements, by themselves** («Ajustes → Bancos»): Boni reads your accounts twice a day through Enable
  Banking, a regulated service that is free for your own accounts. It only reads; nothing in it can move money.
  - What the bank gives is kept as it came in a collection of its own, «Banco». From there you enter it into your
    movements with one button, or let it enter by itself; everything can be undone.
  - What you had noted by hand, or imported from a statement, is joined and never repeated. When Boni cannot tell which
    one it is, it asks.
  - It tells you seven days and one day before the bank's permission ends (180 days at most), and renewing it keeps
    everything.
  - To start: the four steps are on that screen. Statements go on working as before.
- A collection that a connector fills (the mail's, «Banco») no longer offers «Nuevo».
- A collection can be shared with another account of the server: «Compartir…» in its menu (on the phone, in its «…»). You
  choose the person, whether they only see it, propose changes that wait in your Bandeja, or change it, and which columns
  they see. They find it in «Compartido contigo», on the computer and on the phone.
  - Nothing else of yours shows, nor any sign of it: links to other collections, files, the collections inside it and its
    history are never shared, and a column you add later is hidden until you tick it. «Dejar de compartir» closes it at once, and
    so does the trash: a collection or a column back from it is not shared until you say so.
  - What they do is under their name in the history, and is undone as anything else.
  - The other person needs an account on the server and access to your private network, which are made apart. Their
    assistant, their automations and the copy without network do not reach what is shared, and nobody gets notices of it yet.
- «Hoy» has a new button, «Cuándo estás libre»: the days you choose, with the hours nothing in your calendars takes, as a text
  you can change and copy to send to somebody (on Android, also share). It says nothing of what you have; what only you
  should know is told apart. You can also ask for it in the conversation.
  - It counts every calendar, those closed to the models too, so no model reads your hours.
- A second account on the server is now apart from the first one in everything: it finds
  nothing of the first's by any route or tool, does not spend the server's model keys, and neither sees nor starts the
  server's update. It is the ground for sharing with somebody.
  - The accounts there are today go on as they were. If one is somebody else's, `cli.ts keeps-server <name> off`.
- The design of sharing (`docs/datos.md` §12): an answer about when you are free, a collection with somebody, and a
  shared device, each apart.
- **Boni puts what you tell it where it belongs.** It looks first for something of yours about the same thing, then for the
  collection that fits; when two fit equally, it asks.
  - It can add text at the end of a task or a note, without touching what was there.
  - When nothing fits, it proposes a new collection on a card, with its columns and the options of its lists. Nothing is made
    without your «Sí», also when you ask for the collection yourself.
  - When its answer does not say where it put something, a line does: «Guardado en «Ideas».»
  - «Deshacer lo que hizo» takes back a new collection together with what was saved in it. Until now it failed.
  - How well it chooses with a real model is not measured yet.
- «Hoy» shows the events of your external calendars among the rest, in their hour and with their calendar's name: in Boni
  on the computer, in Inicio on the phone and in both «Hoy» widgets. They have no box, and pressing one opens it in Boni
  Calendar. A calendar whose events have not come yet is said by its name.
- «Buscar» finds them too, after your own records. Without a connection it says those calendars are not on the device.
- One rule says what is a task everywhere: a meeting in a collection that keeps events too no longer waits in the phone's
  «Pendientes», and a task made with «Nuevo» in a collection of tasks has its box in «Hoy» from the start. Nothing stored
  changes.
- «Nuevo» in the movements opens the form of «Apuntar gasto», on the computer too: Gasto or Ingreso first, the day and the
  account already set. An expense of 14,50 is kept as an expense and lowers the balance; before, it was kept as income.
  Movements already kept are not touched: one entered from the table without its minus still counts as income until it is
  corrected.
- An automation with changes you have not published says «Con cambios» in the list, and leaving its editor says it once, with
  «Publicar» there. «Publicar» rests when there is nothing to publish.
- «Papelera» has the automations and the collections you delete too, each with «Restaurar». They are not deleted forever:
  «Vaciar» leaves them.
- «Lecturas de las IAs» counts only what the AIs read, no longer what you opened.
- A proposal for an appointment that has not started no longer offers «Hecha».
- In the sidebar, showing a collection's notes has an icon of a list that unfolds instead of an eye, and «Borrar colección»
  is off, saying what it has inside, until it is empty.
- Writing «/colección» in a page finds the tables.
- What the AI sees is chosen once for all the collections («Ajustes → Privacidad», «Todas las colecciones»). Under it are
  only the ones that are different, with «Otra colección» to find any other by its name. Every collection keeps the level
  it had. Choosing a more open level for all says first how many collections it opens.
- A collection can be «Como todas», or as the one it is in, from Settings and from its own page. A new one is as all. One
  chosen «Visible» stays visible when all are closed.
- A private collection has «Desbloquear…» in Settings, which goes to its page; a page open behind Settings says at once a
  level changed there; and a collection's number of elements is the same in Settings, in its table and on the map.
- Boni Calendar's reminders are chosen once for all the calendars («Ajustes → Avisos», «Todos los calendarios»). Under
  them are only the calendars that are different, with «Otro calendario» to add one and an ✕ to take one back to the rest.
  Every calendar goes on reminding as it did: until one is chosen for all, nothing new reminds.
- A calendar's own reminders are in its properties, each with «Como todos», and the menu's «Avisos…» opens them there. An
  external calendar has those same properties: name, address, colour, its copy and its reminders.
- «Ajustes → Privacidad» keeps its name and has two headings: «Lo que Boni recoge solo» and «IA», over what the AI may see
  of each collection.
- Ajustes › Cuenta has «Dispositivos»: every device with a session on the account, and «Cerrar sesión» for any but the one
  in use, such as a lost phone's. It is out at once, gets no more notices, and deletes what it had kept as soon as it
  reaches the server.
- Ajustes › Cuenta › «Dispositivos» says which app each one is, Boni or Boni Calendar. A session from before says it once
  that app is opened again.
- Closing a device's session also stops what it had asked and was still on its way, such as a message to Boni half done.
- Boni Calendar on Android keeps its session encrypted, with a key that never leaves the phone. Updating the app does not
  sign out: the session it already had is encrypted the first time the new version opens.
- Boni's desktop app keeps the server's backups on the computer too, by itself while it is open: the last fourteen days,
  encrypted, bringing only what is new. «Ajustes → Tus datos» has the switch, the folder, when they were last brought up
  to date and what they take. A notice says so if a week goes by without it.
- With that folder and the server's key the whole of Boni can be recovered on another machine; the key is never copied with
  them. The first time brings everything (about as much as the server's backups folder takes).
- Ajustes → Correo: disconnecting the mailbox and connecting it again no longer makes a second «Correos» with the same mail
  and files twice: it goes on from where it was. A mailbox just connected or changed brings in only its recent mail,
  not all since 1 November.
- «Colecciones de destino» are marked first and sent together with «Empezar a leer»: before, «Leer correo» started with
  the first one and the rest were lost. «Desconectar» is pressed twice.
- What fails there is said in words (a folder that does not exist, a mailbox disconnected from another device), what is
  typed is not lost on changing tab, and the first check shows its mail without going out and in.
- Memoria: on the computer, the box to correct something long shows it whole.
- Nothing changes in the apps: the design for Boni to ask a web address on its own, to search the internet from the chat and
  to leave replies in his mail's drafts is written (`docs/internet.md`), with a study of browsers made for agents, search
  services and how they fail (§2). The three decisions are taken (§9); the first two can still be changed.
- A widget on the phone's home screen with a view you saved, as on the computer: put «Una lista de Boni» there and choose
  one, for example the payments still to come by their day. It shows the rows that fit, the same and in the same order as
  its table, with their amount and day, and how many more there are.
  - Press a row and it opens in Boni; press its name and the view does. Make it larger and more rows fit; hold it to
    choose another view. There can be several.
  - It always says the hour it is of, and a press on that hour asks again. Without a connection it keeps the last list.
  - A view you delete says so. On signing out nothing of it is left on the phone, and it is back when you sign in.
  - The views are saved on the computer, with «Añadir vista»; nothing is ticked from this widget.
- Boni Calendar no longer shows invented events and tasks. With nobody signed in, on the phone, on the computer and in a
  browser, there is only the screen to sign in; signing in, signing out and a session that ends show the account's
  calendar or nothing. The published apps do not have the invented calendar in them any more.
- «Restablecer datos de ejemplo» is gone from Boni Calendar's settings.
- The old format of the automations is gone: its editor («Formato anterior»), its engine and its place in the list and on
  the map. Everything runs as «Automatizaciones», the ones Boni brings for the mail and the budget included.
  - «Volver al formato anterior» and «Convertir otra vez» are not offered any more. One that had gone back is again its
    automation, with its switch as it was; if its flow was turned off, deleted or changed meanwhile, it is off.
  - A page's button that started an old flow starts the automation it became, which is opened to pages by itself.
  - The panel of a page's «Chat» only opens its automation, where its instructions and what it may do are changed.
  - A question or a confirmation that an old flow left waiting is closed as «Caducada». Its proposals in the Bandeja stay.
  - Nothing is deleted: the old flows and their runs stay kept in the account, and a copy from before is still converted
    when it is opened.
  - The «Solo» switch is not in «Decisiones» any more: what an automation may do without asking is in the «Permiso» of
    its steps.
- The card of what «Leer correo» found says again the words of the mail it comes from and the short note the reading
  left, when there is one. Accepted, the note is kept as the record's text.
- Boni Calendar does what each control says:
  - The «Todo el día» row says «+N más» when a day has more than five, and lists them; they were cut without a word.
  - Searching an event and pressing Enter opens it; it made another one with that name. «N» still makes one by writing it.
  - The pencil makes an event at once; it opened the search.
  - «Avisos…» of a calendar goes to that calendar, and «Propiedades…» of an external one opens its own; they went to the
    first of the list and to an empty form.
  - Done tasks come after what is to be done, in the month and in the «Todo el día» row.
  - «Mostrar todos los calendarios» is there with any calendar hidden, and «Eliminar» is off in an external event.
- In Boni, a proposal that cannot be marked done says why in words.
- Ajustes → Modelos → «Añadir modelo» offers Claude directly with your own Anthropic key: Haiku 5.5, Sonnet 5.6, Opus 5.6
  and Fable 5.2, each with its price. Put the key in «Claves» («Anthropic (directa)»), add the model and press «Evaluar»;
  the calls count in the month's spending at those prices. The API credit that comes with a Claude Max plan pays for them.
- Nothing in the apps changes. Every package Boni is built with was checked against its registry and the public list of
  malware, and from now on a new version waits three days before it can be used, comes only from the registry with its
  hash, and what an assistant obeys on opening the repository is known file by file. pnpm, minimatch and tar are on
  versions with their security fixes.
- Nothing changes in the apps: the design for Boni to call the phone at an hour, or on leaving a place by car, and ask
  what it was told to ask is written (`docs/llamadas.md`): what it uses, its limits, how it is seen and switched off.
- Reading the whole history of a long note takes half the memory in the server while it is still read from the history's
  old form: one of 95 KB changed 400 times came close to all the server has. Nothing changes on the screen.
- An event can repeat on several days of each month: «el segundo y el cuarto martes», or «el día 1 y el 15». In Boni
  Calendar, «Repetir» → «Personalizado…», by months, has «varios martes» and «varios días». Boni can write one too.
- An invitation or an .ics that repeats like that is kept with all its days. Until now only its first day was.
- In a collection the AI «solo sabe que existe», Boni's own acts no longer tell what it says. An answer that depends on it
  («¿he escrito hoy en el diario?») is shown to you as always, but the next message of the chat does not carry it to the
  model.
  - Whatever Boni would create or change because of it asks for your «Sí» first, on a card, also where it would have done
    it at once. With your «Sí» it is a record like any other. In a list with some rows closed that way, the open ones are
    changed at once, as before, and it asks for the closed ones.
- With a slow or cut connection, a change that reaches the server late no longer wins over what you did after it: a cell
  put back to what it said, a note's text taken out, a deleted row brought back, or an expense undone while it was still
  on its way, all stay as you left them.
- The chat you put on a page («/Chat») is now for one thing: the first it asks is what it is for, and your words are its
  instructions. It has a name of its own, in its header and in its conversations. One that has no instructions yet says so,
  offers to write them and still answers.
- A page's chat is changed on the page itself, also after using it: its name, what it is for, its welcome, its buttons,
  what it can see of the page's collections and what it can do. «Guardar» publishes it. What it wants to change still asks
  first.
- The model that answers in a page's chat now knows which blocks and controls the page has, so it can read the right figure.
- Nothing in the apps changes. The Android apps are signed apart from where they are built, so no library ever runs
  beside the key, and every Android library is checked against its written hash before it is used.
- What was typed in a column deleted elsewhere is no longer lost when the app closes just as the server refuses it: it is
  in the notice, with «Restaurar», when it opens again.
- Boni learns better from what you correct. When you reject or change what an «Agente» of yours proposed, «Revisar
  instrucciones» can now suggest **examples** for that step, besides a new text: what came in and what should be saved.
  «Ver el cambio» shows them whole, with how many of your other cases the step gets right with them and without them.
  Nothing is learnt until you press «Aceptar» and publish.
- An «Agente» has a new option, «Ejemplos» («Añadir opción»): up to five, written by you or accepted from a suggestion.
- An example never carries text from outside, such as a mail: it shows «…» in its place.
- The chat can answer with the Claude plan you already pay, through Claude Code on your server and signed in as you. It is off
  until you turn it on in Ajustes → Modelos → «Tu plan de Claude», and then the chat's model menu offers Claude Opus 5.6,
  Sonnet 5.6 and Haiku 5.5 «de tu plan». It spends your plan's limits and adds nothing to the month's spending. Automations
  and the reading of mail go on with the models you had.
- In a page's table, `Tab` in a row's last cell goes to the next row, or makes one after the row just written. Before, it
  landed on the row's bin and Enter deleted the row. The bin is still reached with the arrows and in the row's menu.
- A new number, bar list or chart starts with no collection chosen and asks for it («Elegir datos»). Before, it could be
  born in red and leave the page unsaved. A block half made no longer stops its page from being saved.
- In Boni Calendar, the pencil and the phone's «+» make the event in the days in sight: today when it is one of them, else
  the first.
- A rejected proposal can be brought back to the Bandeja from Registro, with «Restaurar», also once its notice is gone.
- «Buscar» finds the sections of Ajustes by their names («Privacidad», «Avisos»), and «Exportar» in the browser.
- After «Entrar», the Ajustes window closes and the app is there.
- On a collection, Esc only closes what is open (a menu, a panel, the ticked rows). Before, it left for «Mis datos» or for
  the collection it is inside. From a row it still goes back to its table.

## 2026-12-30 (seventy-fourth) — server 0.8.150 · Boni desktop 0.4.115 · Boni Calendar desktop 0.8.43 · Boni Android

What it brings is, above all, that Boni works on the phone without network also with the VPN on, that one chat sees
whatever is on the screen, that a tap on a property changes that property, and that the summary of the tasks arrives again
as a notice. Boni also remembers what failed these days, and changes an automation from a sentence.

Needs:
- In this order: the server, Boni's desktop app, Boni Calendar's on the computer and Boni Android, all on the same day. Boni
  Calendar does not change on the phone.
- **It goes over 0.8.149 (release 73)**, which was tried. The jump from an earlier one was not.
- The server, 0.8.150. From «Ajustes → Servidor», also on the phone, or by asking an assistant for it, with the owner's
  one-time code. No copy by hand, because the piece copies the databases with the server stopped. The database keeps its form.
- **Its first start puts right the automations converted from the old format that read a list as nothing**: a new version
  «De Boni», with the same hour and the same switch. The one before stays in «Versiones», and going back to it is respected.
- Boni desktop 0.4.115 and Boni Calendar desktop 0.8.43, after the server, with one button: «Actualizar», in Boni's «Ajustes →
  Escritorio». An AppImage goes on being replaced by hand.
- Boni Android 0.2.698, from main, through Obtainium. It is the one that works without network with the VPN on, and it does so
  with an older server too.
- With an older server the new apps go on as until now: «Pedir a Boni», «Escribir con IA» and «Qué falló» are not there, a long
  test is lost on screen after 30 seconds, and the chat does not know the filter nor what is being searched.
- **The history's old form is emptied by itself** some days after the move of release 64, whatever version runs. It was tried
  with this one, cut halfway too: nothing changes in what is seen, and from then on no release before 64 can be put back.
- **Going back to 0.8.149 is possible at any time**, and nothing written is lost. What changes while it runs
  is this:
  - the automations put right stay right, and a summary of a long list no longer says how many rows it read;
  - a mail's card comes again without the person and the project it names;
  - what fails meanwhile is not remembered; what was remembered is there again with this one;
  - one refusal of the notices server is again enough for it to say that the key is bad.
- Before putting an older app back, let it send what waits. On Android an older app needs this one uninstalled, and what
  waited goes with it.

Not verified: the apps on a real phone, airplane mode with a real VPN included; the owner's own store, mail and disk; a real
model's answers in the chat about what is on the screen.

What it brings:
- Working without network on the phone, now also with the VPN on, as in airplane mode or with no signal. What Boni asked
  was then left waiting instead of refused: «Movimientos» and the rest did not open, a new row did not appear and the app
  said «Servidor lento».
  - It says «Sin conexión» in a few seconds and opens what is kept on the phone.
  - A new row in a table opens at once to be written, also with a slow server, and is sent once when the network is back.
  - An expense of «+» can be noted with Boni opened without network: its categories and people are kept on the phone.
  - With «Disponible sin conexión» off, it says that there is no connection and that nothing was done.
- One chat for everything: Boni's conversation goes with what you were looking at, also when it fills the screen. On the phone,
  open a list, a record or a page and go to «Boni»: over the box it says «Sobre «Libros»», and «¿cuál es el más antiguo?» is about
  that list. The «×» takes it off.
- Boni also knows the filter you have on and what you are searching for in a table, which day «Hoy» is, and the run of an
  automation you have open («¿por qué falló?»).
- You can ask with several conditions at once («gastos de más de 50 € en octubre»), for what there is on some days in all your
  calendars and collections («¿qué tengo del lunes al viernes?»), for what changed lately («¿qué se cambió ayer?») and for what a
  page says without opening it. What you closed to the AI stays closed.
- On the phone, a tap on a property under a record's title changes that property at once, without opening the list of them
  all: a box is ticked or unticked, an option, a relation or a day opens only its own list or calendar, and a
  number only its field. A notice offers to undo it, and what was unticked or emptied stays there to be put back with
  another tap. «Propiedades» still opens them all.
- On the phone, a tap outside a sheet closes it and no longer presses what was under it.
- A summary of your tasks arrives again as a notice. Automations converted from the old format could read a list as
  nothing: the summary had no text, the phone dropped the notice, and the run said «Completada». Boni puts them right by
  itself when the server starts, as a new version («De Boni»); the one before stays in «Versiones».
- An «Avisar» whose text comes out empty is not sent, and its run says «Aviso vacío».
- A summary of a long list reads as many whole rows as fit, and starts by saying so when some are left out («Solo los 30
  primeros de 72.»). It also knows which dates are past, today or to come.
- «Leer correo» fills again the person who writes and the project a mail names, when the collection it proposes to has a
  field for them: since it became an automation, the step «Buscar relaciones» found them and left the fields empty.
- Boni remembers for 14 days everything that stopped working by itself (mail, external calendars, models, the daily copy, the
  phone's notices, automations on a schedule), also what passed before it was worth a notice, with what the server was going
  through then. Ask it «¿por qué falló a las 16:32?», or look in Ajustes → Servidor → «Medidas», «Qué falló».
- An assistant reads the same with the new tool `server_failures`.
- Boni no longer blames a key, a password or an address for what may be a passing failure of another server. It asks
  again first (a model's provider after two seconds, the phone's notices for three minutes, the mail at its next check),
  and only then says what to change. If after an hour the cause is still not sure, the notice says so.
- When something fails while the server's disk is very slow, the notice says that this may be why, also when it works again.
- A notice that the notices server refuses for a moment is no longer lost: it is sent again for about three minutes, and the
  phone shows it once.
- «Pedir a Boni», at the foot of an automation's canvas beside «Probar»: say what you want changed («añade un aviso si se
  pasa del presupuesto») and Boni shows the change over the draft, step by step, with what each value was and will be.
  Untick what you do not want, then «Aceptar». Nothing changes before that, and one «Deshacer» takes it all back.
- «Escribir con IA», under the code of a «Código» and under any expression: say what it should do and use the code it
  proposes, or not.
- The model gets what you ask, the draft and the names of your collections, fields and options, never what your rows
  hold. A permission at «Sí» comes down to «Preguntar» in the steps it changes.
- «Probar» in an automation shows the answer of a test however long it takes. It was lost on screen after 30 seconds, as
  «Tiempo de espera agotado», though the server went on. It says «Probando…» until it ends, also if the connection is cut
  for a moment. A step you change meanwhile comes back marked «desactualizada», and what comes of a test never shows in
  another automation you opened since.
- In Boni Calendar on the computer, a note or a proposal you ask for is no longer lost while its window loads. If Boni's
  address had been changed with something written and not sent yet, the calendar could take that window to send it, and
  the note did not open.
- The tools of the move from Obsidian are gone from the server's `cli.ts`: `reshape` (with its `--undo`) and `embeds`.
  Notes, their links and their files stay exactly as they are; what that move did can no longer be undone with one
  command. Nothing in the apps changes.

## 2026-12-30 (seventy-third) — server 0.8.149 · Boni desktop 0.4.114 · Boni Android

What it brings is, above all, that a mail is no longer lost whole for one thing Boni cannot use in it, that a mention goes on
naming its record after a change of name, and that a relation's names open their records. The assistant and the automations
mend what trying them with real models showed, and what is written with a bad connection stays where it was written, once.

Needs:
- In this order: the server, Boni's desktop app and Boni Android, all on the same day. Boni Calendar does not change, on the
  computer or on the phone. With an older server the new app goes on as until now: mentions keep the old name and
  «Relacionado» ends at 50.
- **It goes over 0.8.148 (release 72)**, which was tried. The jump from an earlier one was not.
- The server, 0.8.149. From «Ajustes → Servidor», also on the phone, or by asking an assistant for it, with the owner's
  one-time code. No copy by hand, because the piece copies the databases with the server stopped.
- **Its first start adds a table to the database**, in an instant, for the names records had. It is filled from the history the
  first time a note with mentions is opened, which takes a second or two that once, and nothing in a note is written.
- Boni desktop 0.4.114, after the server, with one button: «Actualizar», in Boni's «Ajustes → Escritorio». An AppImage goes
  on being replaced by hand.
- Boni Android 0.2.686, from main, through Obtainium, on the same day.
- **After the update some cards may come from old mails**: those of the last 30 days that were given up are read once
  more, a few a day, after the new ones.
- **An automation with no limits of its own may now take 5 minutes and 100 calls to models a run** (it was one minute and
  20). To keep the old ones, write them in its «Ajustes». The month's budget in «Modelos» is the same.
- **What «Clasificar» labelled in a list before this version is worth a look**: with some models each label could be one row
  off. Nothing is corrected by itself.
- **Going back to 0.8.148 is possible at any time**, and nothing written is lost. What changes while it runs
  is this:
  - mentions say the name that is written in the note again; names changed meanwhile are known once this one is back;
  - an automation whose limit of calls to models is above 40 does not run, and says that the limit is over its ceiling;
    it runs again with this one, or with 40 or fewer;
  - a mail with one thing that cannot be used is lost whole again, and is read once more when this one is back.
- Before putting an older app back, let it send what waits. On Android an older app needs this one uninstalled, and what
  waited goes with it.

Not verified: the apps on a real phone; the owner's own store, mail and disk; an invented mail read again with a real model
after the update.

What it brings:
- One thing Boni cannot use in what the model answers about a mail (a link in a title, a date that does not exist) no longer loses the
  whole mail. The good things are proposed, and the run in «Leer correo» → «Ejecuciones» says what was left out: «dejó fuera 1 cosa que no
  valía: un título llevaba un enlace». The model is asked a second time and told what was wrong.
- The same when Boni does not get a usable answer on where something goes (it asks you) or on its other fields (they stay empty).
- A mail Boni gives up on, after several tries, is told once to the app and the phone. The notice opens its run, which has «Abrir el
  correo» and «Reintentar».
- The mails of the last 30 days that were lost this way are read once more after the update, a few a day, after the new ones.
- «Clasificar» in an automation puts each label on its own row. With some models the labels came back one row off, with
  no error: what they saved before this version is worth a look. Labelling a list in the chat had the same fault.
- «¿Cuántas tareas pendientes tengo?» counts the ones whose box was never ticked too.
- An «Agente» stops far less: it is told how to write its searches, an answer Boni cannot read is asked again once, and it
  does not propose the same thing twice.
- The models that always reason (Sonnet 5.6, Opus 5.6 and others through OpenRouter) can read for you: every reading failed.
- An automation starts with 5 minutes and 100 calls to models a run (it was 60 seconds and 20), up to 10 minutes and 200:
  «Resumir» with medium or long texts stopped after 20 rows. An automation that already says its own limits keeps them.
- A record or a page that changes its name keeps its mentions. A note that says `[[its old title]]` shows the new name, and
  opens it, instead of «No existe»; also what was renamed before this version.
- No note is written because of it: with the caret in the mention you see what the text says, with «Ahora: …» beside it, and
  undoing the new name leaves everything as it was.
- When it may be of two (both had that title, or a new one has it now), it asks which, and says which one «Se llamaba así».
- With no network it opens the ones the open notes already knew; of the others it says «Sin conexión».
- A relation's names open: in a table, on a card and in a record's page, press the name and its record opens; press the
  rest of the cell, where a pencil shows, and the list to change it opens, as until now. With the keyboard, `Tab` stops
  at the cell and then at each name.
- From a table or the panel beside it, the linked record opens in the panel and the table stays; from a record in full
  it takes its place, and Back returns.
- One in the trash, deleted for good or not on this device with no network says so, and what was open stays.
- «Relacionado» is no longer only its first 50: «Cargar más» gives the rest.
- The first message of a new conversation, sent with a bad connection, stays in that conversation with «Reintentar». It went to another
  one before.
- An expense corrected after «No se pudo guardar» is there once, as you corrected it, also when the server had saved the first one.
- A message Boni already had is no longer in the bar too when you open the app again; and one that was on its way when you closed the
  app, and did not arrive, is in the bar instead of lost.
- An expense whose connection was cut just as it was being sent may be on the server. Undone with no network, Boni no longer says
  «Deshecho: ya no cuenta»: it says «Sin conexión», and the expense goes on waiting where you can see it.
- The expenses that wait go as soon as you open Boni or sign in again, as the other changes did, not up to a minute later; and
  signing out counts them in «Quedan 3 cambios por enviar».
- What you type in a column that was just deleted on another device waits in its notice, which can bring the column back, also when the network
  goes at that very moment. It was dropped before.

## 2026-12-27 (seventy-second) — server 0.8.148 · Boni desktop 0.4.113 · Boni Calendar desktop 0.8.42 · Boni Android · Boni Calendar Android

What it brings is, above all, that «Buscar» finds what was said in the conversations with Boni, a notice a day of what was
left undone, and a widget on the computer with a view of yours. What is noted down quickly is no longer lost or
saved twice, a fault takes only its own part of the screen, and links between records and signing out are mended.

Needs:
- In this order: the server, Boni's desktop app and Boni Calendar's, and both Android apps, all on the same day. With an
  older server the new apps go on as until now: conversations are found by their title, «Ajustes → Avisos» says «No se
  pudo cargar» and the widget with a view cannot be added.
- **It goes straight over 0.8.146 (release 70) and over 0.8.147 (release 71)**; both were tried. Over 0.8.146 it brings what
  release 71 does too. Who comes from an earlier one reads what release 70 needs; that jump was not tried.
  Better not to stop at 71: its app can go on sending, without end, a change to a row that had just been moved.
- The server, 0.8.148. From «Ajustes → Servidor», also on the phone, or by asking an assistant for it, with the owner's
  one-time code. No copy by hand, because the piece copies the databases with the server stopped.
- **Its first start changes the shape of the database**, in an instant, and then the server indexes everything again by
  itself while it answers, the newest first. Until it ends, some old conversations are found only by their title. Turned
  off halfway, it goes on where it was.
- Boni desktop 0.4.113 and Boni Calendar's 0.8.42, after the server, with one button: «Actualizar», in Boni's «Ajustes →
  Escritorio». The apps of release 70 and of 71 go straight to these. An AppImage goes on being replaced by hand.
- Boni Android 0.2.678 and Boni Calendar's 0.1.250, from main, through Obtainium, on the same day.
- **Putting a collection inside another may be refused** since release 71, saying which column and why. Before, two columns
  that were not the same became one.
- **An automation you already have may list in another order** where it sorts by a text, and a limit after it may leave
  others out. Look at those that do.
- An assistant's search over everything no longer finds what was said in the conversations.
- **Going back to 0.8.147 or to 0.8.146 is possible at any time**, and nothing written is lost. What changes while it runs
  is this:
  - conversations are found by their title only, and there is no notice a day; its hour is still there after;
  - an expense that came back as «1 sin enviar» is not shown until this one is back, unless the device had it already;
  - an account with no calendar does not end its session on the server when it signs out;
  - a widget with a view says that its chart is no longer there, until this one is back;
  - in 0.8.146 besides, what release 71 says of going back.
- Before putting an older app back, let it send what waits, and take off the widgets with a view and, for the apps of release
  70, the one of «Hoy». On Android an older app needs this one uninstalled, and what waited goes with it.

Not verified: the apps on a real phone, and so the notice of each day and the «Hoy» widget there; a real model; the owner's
own store and disk.

What it brings:
- «Buscar conversaciones» and «Buscar» find a conversation by what you or Boni wrote in it, not only by its title. The line
  where it was said shows under the title, and opening it goes to that message, however far back it is. Accents and
  capitals do not matter; several words must be in one message and its answer.
- A deleted conversation is not found, and one brought back is. What is said on another device is found in seconds.
- What was said is found only by your own apps. The general search of a connected assistant or of Boni's model, which could
  until now give back a message whole, no longer looks in the conversations.
- «Avisarme de lo que quedó sin hacer», in Ajustes → Avisos: off until you turn it on. At the hour you choose, one notice
  a day says how many tasks of earlier days are still undone and the first names; press it and Boni opens on «Hoy»,
  with the list as it is by then. A day with nothing left sends nothing.
  - It goes to one device: the phone whose app registered last or, if it does not take it, the computer. A task that
    repeats counts once.
  - With the server off at that hour, or no device within reach, it comes later that same day.
- A widget on the computer's desktop with a view you saved: Ajustes → Escritorio → «Añadir widget» → «Vista guardada»,
  and choose one, for example the payments still to come by their day. It shows its first rows, the same and in the same
  order as its table, with their amount and day; press one and it opens in Boni.
  - What you change on the phone, or Boni does, in the rows or in the view itself, is in it in a few seconds, also with
    Boni only in the tray. Without a connection it says since when it is.
  - A view you delete says so in its widget, which stays until you take it away. On signing out nothing of it is left.
  - Only on the computer, and only to look at: nothing is ticked from it. A calendar or a diagram is not offered.
- What is noted down quickly is there once, with what was typed, or Boni says why not:
  - Boni closed while an expense is being saved, or on a poor network: it is kept on the device first and goes later.
  - An expense the server said it kept and could not write afterwards (its category was deleted meanwhile) comes back
    as «1 sin enviar», with why and «Corregir». Before, it was lost without a word. A category renamed meanwhile is the
    same one.
  - An expense of a category whose «Nombre» was changed keeps its category: it was saved without one.
  - A shortcut or «+» touched twice makes one; «Guardar» again after the server failed is the same expense, not another.
  - «Apuntar gasto» left open over midnight is saved on the day it is saved.
  - A shortcut of the phone's launcher no longer throws away an expense half typed: it asks first.
  - Going somewhere else while a new row or an expense is being saved: Boni stays there, and leaves no empty row.
- **A new row made with a bad connection no longer loses what you write in it on that device.** If the row had reached the
  server without this device knowing, and somebody wrote in its text on another device meanwhile, coming back to the
  window as the connection returned put the other text in place of yours. Now both stay.
- **A change to a row that had just been moved to another collection is sent once**, and waits in its notice when it has
  no place there. Sent twice at the same moment, Boni could go on sending it without end.
- Links between records hold. A row that is open, beside its table or in full, follows what changes on another device
  within seconds: its values, what points to it in «Relacionado», and the new name of what it links to. A table does the
  same with the names of what its rows link to.
- One deleted for good elsewhere is «Borrado para siempre» at once in the table that links to it, without its name.
- A record moved to another collection keeps its links on both sides: «Relacionado» still lists them. Duplicating a row
  linked to one no longer fails, and putting an export back no longer loses the row's other links.
- The list a relation picks from:
  - takes what you type as soon as it opens, and has every record, not only the last 2,000;
  - tells two of the same title apart by what each says, and Enter picks neither for you;
  - shows one that is in another collection now, so it can be taken off.
- A link whose name has not arrived says «un registro», never «Sin título» nor an internal code.
- With no network, a mention whose title is found once, with some collection not on the device, offers it and says which
  collection is missing, instead of opening it as if it were the only one.
- When something breaks as it is drawn, only that part goes, in Boni and in Boni Calendar, on the computer and on the
  phone: a page's block, a table, a row's panel or one of its properties, a field of a form, an editor, a card of the
  Bandeja, a widget, a dialog, the calendar's view. It says «Esta parte ha fallado» with «Volver a intentar», and the
  rest goes on working; until now the whole window went blank.
- What was written and not sent yet is still there, and is sent.
- If the whole window cannot go on, or the app cannot start, it says so with «Volver a cargar», never a blank window.
- **A chart by name and the step «Ordenar» go as the tables do**: «Tema 2» before «Tema 10», «Álgebra» before «Zoo»,
  capitals and accents aside. **An automation you already have may list in another order** where it sorts by a text, and
  «Buscar filas» with «Ordenar por», a limit after either, and «Mínimo» or «Máximo» of a text go by the
  same order. Numbers, days and hours stay as they were.
- The Mapa names the model that will answer: change a row «De la cuenta» in «Modelos» and what no model has answered
  yet, and the steps of an automation of before, say the new one.
- In «Deshacer lo que hizo…», what stays because an automation changed it after says which automation.
- An open table with «Creado por» says an automation's new name a few seconds after it is published, with no reload.
- An account that has no calendar in Boni is no longer refused what is its own. Signing out of Boni Calendar ends its
  session on the server too; Boni on its phone gets its notices; and in Boni Calendar its external calendars and
  preferences work, and «+ Añadir calendario» adds the first one (or «Deshacer» brings back the last one taken away).
- In the diagram of «Mis datos» and in the editor of the flows of before, pressing a box while the drawing is still moving
  by itself (just after «Recolocar», or while the chosen step comes into view) opens it, as on the map. Before, that press
  could be lost.
- On the map of «Automatizaciones», pressing a box while the map is still settling into place always opens its panel: the
  map now holds still under the press. Before, that press could be lost.

## 2026-12-26 (seventy-first) — server 0.8.147 · Boni desktop 0.4.112 · Boni Calendar desktop 0.8.41 · Boni Android · Boni Calendar Android

What it brings is, above all, «Hoy» as a widget on the computer's desktop and on the phone's home screen, with what was left
undone from earlier days, and what the device keeps up to date with Boni closed. Besides, faults found by trying Boni on
purpose in the conversation on two devices, in changing a collection's shape and in closing a session are mended.

Needs:
- In this order: the server, Boni's desktop app and Boni Calendar's, and both Android apps, all on the same day. With an
  older server the new apps go on as until now, without the «Hoy» widget nor what was left undone.
- **It goes straight over 0.8.146 (release 70)**. Who comes from an earlier one reads what release 70 needs too; that jump
  was not tried.
- The server, 0.8.147. From «Ajustes → Servidor», also on the phone, or by asking an assistant for it, with the owner's
  one-time code. No copy by hand, because the piece copies the databases with the server stopped.
- Its first start changes nothing in the shape of the database, and starts nothing long. A message that a server which
  stopped left half answered says so from then on, and can be tried again.
- Boni desktop 0.4.112 and Boni Calendar's 0.8.41, after the server, with one button: «Actualizar», in Boni's «Ajustes →
  Escritorio». The apps of release 67 and of 70 go straight to these. An AppImage goes on being replaced by hand.
- Boni Android 0.2.666 and Boni Calendar's 0.1.239, from main, through Obtainium, on the same day.
- **Putting a collection inside another may now be refused**, saying which column and why. Before, it was done and two
  columns that were not the same became one.
- The seven days of the history go on as they were: this release neither starts them again nor needs them ended.
- **Going back to 0.8.146 is possible at any time**, and nothing written is lost. What changes while it runs
  is this:
  - a file sent again after its answer was lost may be kept twice;
  - an option chosen without a connection, in a column made a text meanwhile, is written by its inner name and
    stays so;
  - a collection put inside another here and taken out there is shown without the columns both share until it is put in again;
  - what «Hoy» changed in one day of a task that repeats is seen, but not taken back with one press.
- Before putting an older app back, let it send what waits, although what waits here goes from Boni desktop 0.4.111 too.
  The «Hoy» widget has nothing to show in that app: take it off first. On Android an older app needs this one
  uninstalled, and what waited goes with it.

Not verified: the apps on a real phone, and so how the «Hoy» widget is drawn there, whether Android brings the copy up to
date every night and what it takes of the battery; a real model; the owner's own store and disk.

What it brings:
- «Hoy» as a widget, on the computer's desktop and on the phone's home screen: today's events and tasks and, under them,
  what was left undone from earlier days. Tick a task there without opening Boni; its name opens its note.
  - On the computer: Ajustes → Escritorio → «Añadir widget» → «Hoy».
  - On the phone: hold the home screen, Widgets, Boni, «Hoy». Make it taller for more lines. It says the hour its list is
    of; press that hour to ask again.
- A task ticked without a connection, in either widget or in «Hoy» in the app, stays ticked and is sent when the
  connection is back. Before, the app put it back as it was.
- Ticking in «Hoy» a task that repeats and is kept in one record marks that day only. Before, it marked the whole series.
- «Hoy» on the computer and Inicio on the phone show «Sin hacer de días anteriores» under today's list: the tasks of your
  calendars whose day passed with their box unticked, the latest first. Tick one, press «Pasar a hoy» or open it; both
  have «Deshacer», and Boni Calendar shows the change. Five are shown, the rest behind «Ver más».
- A task that repeats is there once, for its last time only; putting it on today leaves the rest of the series alone.
  Events and tasks with no day are not listed.
- For a notice each day of the tasks left undone that do not repeat, the template «Avisarme cada día de unas filas»
  already does it: choose the collection and, in its search, «Fecha, antes de, hoy» and «Hecha, sin marcar». A day with
  none sends nothing. A task that repeats is better left out there (one more condition): it would be told every day.
- **What changed last night is on the phone in the morning, also in airplane mode and without having opened Boni.** The
  phone brings its copy up to date with Boni closed, every 6 hours or so, on Wi-Fi and with the battery not low. On the
  computer it does it from the tray, within a quarter of an hour of a change. Also when Boni was left behind another app
  and not closed: its screens are read again as it comes back.
- **With a slow connection, what this device keeps is on the screen at once** and the server's takes its place when it
  comes: collections, notes, pages and their figures. Measured on the computer with 2,800 rows and a connection that takes
  0.4 s: a collection opens in 0.13 s instead of 0.59 s. Nothing moves as it comes, and what you are typing stays.
- **What is typed on the phone just as Boni comes back to the front is always sent.** It could stay unsent if it had no
  connection at that very moment.
- **With several windows open, signing out and in again always brings the copy back.** Now and then it could stay without
  one until Boni was started again.
- To try it: at night change something on the computer with the phone on Wi-Fi; in the morning, before opening Boni on
  the phone, turn airplane mode on and open it. Not tried on a real phone yet, nor what it takes of its battery.
- The conversation with Boni open on two devices at once: what is written, corrected, undone, renamed, pinned or
  deleted on one shows on the other in seconds, in one order. A question answered on one goes from the other, and what
  was half written in it stays in the bar.
- A message whose answer was lost is never done twice when it is tried again. One that did not arrive stays when another
  conversation is opened, and when the app is closed it is back in the bar.
- A conversation deleted on another device says so, with the way to bring it back; a message sent to it no longer goes to
  another conversation.
- Long conversations show whole (until now, only the last 200 messages), and reading further up is not pulled down when
  something new comes.
- If the server restarts while Boni answers, the message says so and can be tried again, in place of waiting for ever.
- Changing a collection's shape no longer mixes up or loses values:
  - A collection put inside another keeps what each row says: the values of a list go by their names, and one that does
    not fit there stays where it is, with a notice that says which column, why and what to do. The collections inside it
    are looked at too. A deleted column is no longer in the way.
  - Taken back with «Deshacer», it is as it was; what was written or changed since stays.
  - A row moved with «Mover a…» keeps what the other collection has a column for, by its name, and the notice says what
    has no place there. «Deshacer» brings it back, never over something newer.
  - In «Diagrama», «Deshacer» after leaving a collection on another puts it back in the one it was in.
  - «Historial» shows the names of a list's values also after the column became a text or the row was moved.
  - What was chosen without connection, or in a window that had not seen the change yet, arrives as what was chosen, also
    when the column became a text, or the row or its collection was moved meanwhile; when there is no place for it, the
    notice names it.
  - What a field's limit hid from an assistant stays hidden in the row's history after the row is moved to another
    collection.
  - Left as it is: a saved view that filters by a value of the moved collection's list has to be given that value again
    when the other collection's list calls it by another id.
- A session closed from elsewhere, or that ends, loses nothing of what was being written in Boni: the message sent just
  then, one being corrected, the words of an answer, and an automation half changed are there when the same account is
  back. None of it is ever sent with another account that signs in meanwhile.
- Boni Calendar shows nothing of the account once its session is closed from elsewhere, nor keeps a copy on the device;
  until now the events stayed on the screen. What was not sent yet waits, and goes on signing in again.
- A device signed out from elsewhere stops at once: what it was still sending is not written, and a file or an export it
  was downloading is cut.
- On the server's console, `password <user>` changes a forgotten password, and `revoke <user> <device>` says which devices
  there are when the name is not one of them, in place of «0 sessions ended».
- Whoever fails to sign in on purpose from the internet no longer keeps anybody from signing in from the private network.
- A file sent again after a lost connection is kept once: pasted in a page with «Reintentar», added again to a table,
  attached to a conversation or given as an answer, from the computer and from the phone. Before, the server could have
  kept it already and there were two («foto (2).jpg»). Two files of the same name are still two, and so is the same
  photo added twice on purpose. If Boni is closed in between, it may still be kept twice.
- Two phones with Boni Calendar no longer have the same name («Android»): each logs in with its model, and
  «Ajustes → Datos» shows the name and lets him give it another as he signs in. A phone that is already signed in keeps
  the old name until it signs in again.
- In a collection of more than 2,000 rows, a row brought back with «Deshacer» returns to its place and not to the end of
  the table; one added elsewhere shows first, as in a small one.

## 2026-12-25 (seventieth) — server 0.8.146 · Boni desktop 0.4.111 · Boni Calendar desktop 0.8.40 · Boni Android · Boni Calendar Android

What it brings is, above all, working without a connection whole: rows are made, changed and deleted on the computer and the
phone, and joined on return with what others wrote meanwhile. Besides, the month's spending as the providers charge it,
a budget that holds, and signing out leaving nothing of the account on the device. Who comes from release 67 or 68 gets the
ones between with it: their own entries, the next ones, say what they bring.

Needs:
- In this order: the server, Boni's desktop app and Boni Calendar's, and both Android apps, all on the same day. With an
  older server the new apps make and delete nothing without a connection, as until now.
- **It goes straight over 0.8.143 (release 67), 0.8.144 (68) and 0.8.145 (69)**: there is no need to install any between.
  What follows is what all of them need. From an earlier one it was not tried.
- The apps go straight to these from the ones of release 60 or 66 to 69. Until they are updated, those work with this
  server. What waits until every app is updated is as in release 67: «Al cambiar», «Al abrir», the blocks fed by an
  automation, the names given to tables and «Paquetes», which an app before release 62 may spoil.
- The server, 0.8.146. From «Ajustes → Servidor», also on the phone, or by asking an assistant for it, with the owner's
  one-time code. No copy by hand, because the piece copies the databases with the server stopped.
- Over 0.8.145 its first start changes nothing in the database. Over the other two it adds tables and columns, with none of
  the owner's data changed, and makes the search index again while it answers: seconds or, on a slow disk, a few minutes. Over
  0.8.143 its image takes about 120 MB more.
- **A script that shares its key with an assistant stops with «mcp-only»**, from the first time the assistant uses that key
  (since release 68). Give the script its own, made with `node src/cli.ts token <name> <device> --app`. Going back does not
  open the old key again.
- **A call to the MCP with an argument that the tool does not know is refused** (since release 69), and nothing of it is done.
  The answer names the argument. A script that sends one too many stops working until it is taken out.
- **Look once at the rules of a collection whose column was made another kind before release 68** («Partes con otro nivel»,
  in what the AI sees of it). One that asks something the column cannot answer closes everything and says so. One that reads well in
  both kinds («no está vacía») cannot be told from a good one.
- The seven days of the history go on as they were: this release neither starts them again nor needs them ended.
- **Going back to any of the three is possible at any time**, and nothing written is lost. What changes
  while 0.8.145 runs is this:
  - a row made or deleted without a connection waits on its device, in sight, and goes when this release is back. A change
    does go; if it clashes, the app says so, and not the Bandeja;
  - the Bandeja's question about a row deleted without a connection does nothing when accepted, and goes on waiting;
  - the budget may be passed for up to half a minute, and what is charged for a failed call is not counted.
- Going back to 0.8.144 or 0.8.143 changes this
  besides:
  - an event that repeats on «the second Tuesday» shows without its repetition, and changing it there takes it away;
  - a card of an accepted invitation does not change the place or the link. In 0.8.143 it does nothing;
  - «Buscar» finds by its old rule, until this release is back.
- Going back to 0.8.143 changes this
  as well:
  - limits by field or by record do not hold: what they hide is read again. To keep a part hidden, set the whole collection
    to «Nada» for that one before. A rule of «Partes con otro nivel» stops hiding if its column changes there;
  - the phone keeps for a day what «Dónde has estado» goes on recording, and then stops.
- Before putting an older app back, let it send what waits. An older desktop app does not show the rows made or deleted
  without a connection, but keeps them for when the new one is back. On Android an older app needs this one uninstalled, and
  what waited goes with it.
- To go back to Boni desktop 0.4.108, turn off «Disponible sin conexión» in «Ajustes → Tus datos» first, or sign out. That
  version would leave the copy on the computer's disk.
- Boni desktop 0.4.111 and Boni Calendar's 0.8.40, after the server, with one button: «Actualizar», in Boni's «Ajustes →
  Escritorio». An AppImage goes on being replaced by hand.
- Boni Android 0.2.648 and Boni Calendar's 0.1.234, from main, through Obtainium, on the same day. Boni for Android asks
  for the phone's location only when «Dónde has estado» is turned on.

Not verified: the apps on a real phone, and so what the phone sends with Boni closed; a real model or its bill; a real
mailbox; the owner's own store and disk.

What it brings:
- **Without a connection you can now make and delete rows too**, on the computer and on the phone, as you do with one. «Nuevo»
  leaves the row in its table and you go on writing in it; a deleted one goes, with «Deshacer». Before, both said «no se ha hecho
  nada».
  - The bar says «Sin conexión · 3 cambios por enviar»: press it for the list, each with «Copiar» and «Descartar».
  - Back with a connection you do nothing: «Enviados 12 cambios». The phone sends them with Boni closed too.
- **What you wrote without a connection never takes the place of what was written meanwhile on another device.** Different
  columns, or different paragraphs of a note, both stay. The same column keeps what is there, and yours waits in the Bandeja
  («Dos valores a la vez»). A row you deleted and somebody changed since is not deleted: the Bandeja asks.
- **What could not be sent says why and stays**: its collection is in the trash, or its row is now in another one, with «Restaurar» or
  «Copiar lo escrito». Signing out with something to send asks first.
- To try it: put the phone in airplane mode, change a date, make a row and delete another, change the title of the first
  on the computer, and turn the network on again.
- **What you type is safe also when Boni is closed by force just after a clash.** If another device had changed the same
  note, page or cell, yours was joined and sent again, and until the answer came it was only in memory: a crash or a power cut in
  that moment lost it. Now it is on the device first.
- **«Cerrar sesión» counts what is still to send in every window of Boni**, not only in the one where you press it.
- **The month's spending in «Ajustes → Modelos» counts everything a provider charges.** Answers cut short, refused or of no
  use, and an evaluation that stopped halfway, were paid for and not counted. A call you stop with «Parar», or that took too
  long, is counted once with no price, and the page says how many of those there are («3 llamadas sin precio conocido, sin
  sumar») instead of leaving them out in silence. Each model shows its own spending again: many said «—».
- **The budget holds with several automations at once.** They could go well past it for up to half a minute; now only the
  calls already on their way can. Raising or lowering it counts at once, and it warns again for the new amount.
- **A refused key says so beside it**, in «Claves», and why. A new key is used from that moment, also by what was already
  running, and judged anew: if it is refused too, you are told.
- **A row «De la cuenta» whose label has no model left is «Sin modelo» in the conversation too**, and says where to choose
  one. Before, the server's model answered in its place without saying it.
- «Ajustes → Modelos», left open on the computer or the phone, shows by itself what the other one changes, and what it
  refuses is said in words, never as a code such as «bad-key».
- Widgets, on the computer and the phone:
  - Signing out on the phone takes the chart off the home screen's widget («Entra en Boni para ver tu gráfica») and the
    names off the pinned shortcuts; before, the last figures stayed there. Signing in again brings them back. The same
    happens when the session is closed from another device, on the phone and on the computer.
  - The phone's widget keeps its last good picture when a new one cannot be drawn, and says when its numbers are from if
    they are not of today. It is drawn again as you leave Boni.
  - An expense added on the phone is in the computer's widgets in about four seconds; before, up to a minute.
  - Each widget keeps its place on the computer when you hide others, start Boni again or unplug a screen.
  - A chart with older numbers says since when («Sin conexión · datos de hoy, 14:30»), and a deleted one says that it no
    longer exists instead of showing its last numbers.
- Signing out takes the account's notifications away, in Boni and in Boni Calendar, on the phone and on the computer:
  those on the screen or in the system's list go, and a reminder already set for later does not come. Before, on the
  phone they stayed until you swiped them away. The same happens when the session is closed from another device:
  on the computer in about half a minute, on the phone the next time the app asks the server (Boni Calendar does about
  every three hours while the phone is awake, Boni when you open it or its widget is drawn again).
- A device whose session was closed from another one stops hearing from the account at once. Before, a computer with
  Boni in the tray could go on receiving notices until it lost its connection.
- **What a device keeps for working offline always leaves it** when you sign out or switch «Disponible sin conexión» off.
  Very rarely, with something of Boni reading that copy at that very moment, it could stay on the computer, or stop being
  updated until Boni was started again. Boni on the desktop and on the phone.
- **«Unir» works again on the cards of «Leer correo»**, when the possible duplicate is an entry of yours: the entry takes the
  end, the place or any other property it lacked, nothing you wrote in it changes, and no second one is made. Since the mail
  is read by an automation the server refused it («No se ha podido hacer»). The notice says which entry it joined, and
  «Deshacer lo que hizo» of that run takes it back.

## 2026-12-25 (sixty-ninth) — server 0.8.145 · Boni desktop 0.4.110 · Boni Calendar desktop 0.8.39 · Boni Android · Boni Calendar Android

What it brings is, above all, the automations by their names and their steps on the map, in «Mis datos», in «Auditoría» and in
each record's «Historial»; «Buscar» finding what a list, a number or an amount says; invitations with their place and their
link; events that repeat on «the second Tuesday»; and what an assistant writes done whole or refused. Who comes from release
67 gets release 68 with it: its own entry, the next one, says what that brings.

Needs:
- In this order: the server, Boni's desktop app and Boni Calendar's, and both Android apps, all on the same day.
- **It goes straight over 0.8.143 (release 67) and over 0.8.144 (release 68)**: there is no need to install 68 first. What
  follows is what both need. From an earlier one it was not tried.
- The apps go straight to these from the ones of release 60, 66, 67 or 68, with nothing in between. Until they are updated,
  those work with this server. What waits until every app is updated is as in release 67: «Al cambiar», «Al abrir», the
  blocks fed by an automation, the names given to tables and «Paquetes», which an app before release 62 may spoil.
- The server, 0.8.145. From «Ajustes → Servidor», also on the phone, or by asking an assistant for it, with the owner's
  one-time code. No copy by hand, because the piece copies the databases with the server stopped. Over 0.8.143 its image takes
  about 120 MB more.
- Its first start adds tables and columns, and none of the owner's data changes. Then it makes the search index again while it
  answers, in seconds or, on a slow disk, in a few minutes. Until then the older records are found as before.
- **A script that shares its key with an assistant stops with «mcp-only»**, from the first time the assistant uses that key
  (since release 68). Give the script its own, made with `node src/cli.ts token <name> <device> --app`. The assistant goes on
  as it was. Going back does not open the key again.
- **A call to the MCP with an argument that the tool does not know is refused**, and nothing of it is done. The answer names the
  argument and what the tool takes. Until now it was left out in silence, so a script of the owner's that sends one too many
  stops working until it is taken out.
- **Look once at the rules of a collection whose column was made another kind before release 68** («Partes con otro nivel», in what
  the AI sees of it). One that asks something the column cannot answer, or whose column is gone, closes everything and
  says so. One that reads well in both kinds («no está vacía») cannot be told from a good one.
- In release 67 a level of «Quién llega» could be got round by calling the collection another way («Nota» for `nota`). No
  record was changed or read past its level, and it is closed since release 68.
- The seven days of the history go on as they were: this release neither starts them again nor needs them ended.
- **Going back to 0.8.144 or to 0.8.143 is possible at any time**, and nothing written is lost. What changes
  while either runs is this:
  - an event that repeats on «the second Tuesday» shows without its repetition. It is kept, unless the event is changed there,
    which takes it away: do not change those until this release is back;
  - a card of an accepted invitation changes the day and the hour, not the place or the link. In 0.8.143 it does nothing;
  - «Buscar» finds by its old rule, and an option by its name of before. The index is put right when this release is back.
- Going back to 0.8.143 changes this
  besides:
  - limits by field or by record do not hold: what they hide is read again. They hold again when this release is back. To
    keep a part hidden, set the whole collection to «Nada» for that one before going back;
  - a rule of «Partes con otro nivel» stops hiding if its column changes there;
  - what «Dónde has estado» has in the server is kept. The phone keeps for a day what it goes on recording, and then stops;
  - an app goes on showing without network the copy it had, with its date.
- To go back to Boni desktop 0.4.108, turn off «Disponible sin conexión» in «Ajustes → Tus datos» first, or sign out. That
  version would leave the copy on the computer's disk.
- Boni desktop 0.4.110 and Boni Calendar's 0.8.39, after the server, with one button: «Actualizar», in Boni's «Ajustes →
  Escritorio». An AppImage goes on being replaced by hand.
- Boni Android 0.2.637 and Boni Calendar's 0.1.232, from main, through Obtainium, on the same day. Boni for Android asks
  for the phone's location only when «Dónde has estado» is turned on.

Not verified: the apps on a real phone; a real model; a real mailbox; the owner's own store and disk. The change of place of a
card in the servers of before is read in their code, not tried.

What it brings:
- **The map shows what an automation does inside.** On «Mapa», «Ver los pasos» unfolds an automation into its steps, with
  its branches by name, as it did with the flows of before. «Traer correo», «Leer correo» and the reviewer are joined to
  the mail again.
- **A run of an automation is drawn on the map.** Open one in «Ejecuciones» and press «Ver en el mapa»: what started it,
  how each step ended with its rows, the branches it took, the Bandeja and where what it did went. «¿De dónde viene?» of
  something an automation made or proposed shows that run.
- **You can point at a step of a run or of an earlier version** with «Señalar» and ask Boni about it («¿por qué falló
  esto?»). Boni gets the step as it was then and what it did, never the rows, and it is told which version it is.
- Boni no longer looks among the actions of the flows of before once all of yours are automations. While one is left they
  stay, and the runs of a converted one can be asked about for a month more. Their pages and their buttons stay.
- **«Mis datos» names the automations.** In a collection's diagram and in «Leída por» and «Escrita por», each published
  automation that reads or writes it is listed by its name, on or off, with how many times it ran; before, only the flows of
  before were. What an automation wrote, also at its hour, is said to be its own and no longer «Tú». One deleted
  since stays for thirty days for what it wrote, and says that it was deleted.
- **«Actividad de Boni» and «Auditoría» name the automations.** What an automation wrote, also at its hour, says
  «Automatización · » and its name instead of «Tú», and «Personas» and «Tus cambios» show only what a person did.
  «Auditoría» has a new filter, «Automatizaciones».
- **A record's «Historial» and «Creado por» name the automations.** What an automation wrote says «Automatización · » and
  its name instead of «Tú», on the computer and the phone: in the changes, in «Quién hizo qué», over the page's text and
  in the system columns «Creado por», «Modificado por» and «Editores». What is stored stays as it was, and no saved
  view changes its rows: nothing filters or groups by «Creado por».
- **«Buscar» finds what a list, a number or an amount says**, and not only the texts: «Docencia» gives the records that have
  that option, and an amount is found written as the tables do («1.234,50») or plain («1234,5»). The title still goes first.
  - An option you rename is found by its new name at once, and no longer by the old one.
  - A word with only a part in bold, in italics or in a link is found whole.
  - The same without network, on the computer and on the phone, and for what an assistant searches; a column hidden from an
    assistant is not found by it.
- After the update the server makes its search index again by itself while it goes on answering: some seconds, or a few
  minutes on a slow disk. Until then the older records are found as before.
- **The same search on the computer as on the phone.** A table's search finds the rows with every word you type, in any order and
  in any of their cells: «ana cena» finds «Cena de Navidad» with «Ana». The conversations' search and the lists to pick a
  record look the same way. With the app in English, a table's search reads its days and amounts in English.
- **The same order.** A table's groups follow the order of its rows («Álgebra» goes before «Zoo», not after), and «Tema 2» goes
  before «Tema 10» everywhere.
- **Boni writes numbers in its answers as the tables do:** «2.805», «1.234,5», and an amount as «1.234,50 €» instead of as it is
  stored. A year stays «2026». A yes or no among the values of an answer is «✓» or «✗», as in the map, whose values have the same numbers now.
- **An invitation you accept keeps its place and its video-call link**, and its card says them before you accept. They go where
  the calendar of that collection shows them, so the event offers the call; in a collection with no place, into its text.
- **When only the place or the link of an accepted invitation changes, the Bandeja asks**: «Dónde es», as you have it and as it
  would be. A place you wrote yourself stays, and nothing changes without your «Sí».
- **«Cada mes, el segundo martes» (or «el último viernes») repeats every month**, in invitations, in external calendars and in Boni
  Calendar, where «Repetir» offers it by the day of the event; «Personalizado…» has it too. Before, it showed only once.
  - An app older than the server shows such an event with no repetition, and no longer takes the repetition away by changing it.
  - Still shown once, and said: rules with several of them, as «el segundo y el cuarto martes».
- **«¿Dónde va…?» stops asking about an invitation that was called off.**
- **A collection that keeps no hour says so on the card**, with the hour that is lost. Collections with the day and the hour in one
  field, or with a series in one record, now get invitations whole as well; there, a mail that moves a single day of the
  series is proposed as an event apart.
- What an assistant connected to Boni writes ends up as you asked, or it is told why not (task 307). Boni now refuses
  whatever a tool does not know, naming it and the right one, where it was left out in silence: an edit sent with the
  wrong word deleted the old text and said it was done, a query with its rules under another name gave every note, and
  a collection could be made without its columns. **A script or an assistant that sends an argument too many, even one
  that did no harm, is refused from now on**: the answer says which one and what the tool takes.
  - Also refused, with what to do: a title or a collection that is not that of the note given by its id, two notes for
    a property that holds one, a list written as one text with commas, a file whose content is broken, reminders
    Boni does not understand (they erased the ones there were), and moving a collection without saying where.
  - A view or a table that an assistant filters by the name of an option now shows those notes, not an empty table.
  - The assistant is told which options it made, when a note or a line is there twice because it sent the same thing
    again, and why an undo took nothing back. Nothing in the apps changes.
  - Boni's own assistant, asked for a collection with the key of one hidden from it, makes it and is no longer told that
    there is one (left from task 294).
  - Not yet: an assistant that sends the same new page or block twice is not told so.
- Boni no longer goes to another page when the one you are typing in was deleted for good elsewhere and the connection
  comes back before your last words are sent: the page stays, under its notice (task 307).
- **The export carries the models' rules** («Partes con otro nivel»), and importing it puts them back before the items they
  hide. Before, an export left them out in silence, and a collection brought back with it was open to the models where a rule
  had closed it.
  - A limit of the export that the account does not have after the import is named at the end, one line each, with why:
    `NOT LIMITED HERE`. So is an export made before this version, which cannot say which rules there were.
  - Imported over an account with levels of its own, what was chosen there stays: a rule that closes is added, one that
    would open part of what was closed there is not.
- **Changing the condition of a private rule asks to unlock it**, as lowering its level or removing it did: the items that no
  longer match it go to the collection's level.
- **A model cannot open an item by changing the column a rule asks for.** In a conversation, a change that would leave an
  item more open to the models than it was is refused. What you change by hand, with your buttons or your automations is as before.
- A rule set before release 68 on a column that was made another kind since closes every item when it asks something the
  column cannot answer («contiene» in a number, «mayor que» in a text), and the list says so. One that reads well in both
  kinds («no está vacía») cannot be told from a good one: if you changed the kind of a column with rules, look at them once.
- **An automation at «Nada» in a collection leaves no card in the Bandeja for it**, also when its Boni step calls the
  collection by its name instead of its key: the step fails saying it has no permission. «Quién llega» lists such an automation too, so
  its level can be chosen.
- **«Versiones» opens from «Ejecuciones» too.** Pressed in «⋯» with that tab open it did nothing; now it goes to the
  editor's tab with them.
- **The map tells what an automation asks from what it saves.** What waits for your yes is «propone», through the Bandeja
  and with how many cards; «escribe» is only what it saves by itself.
- **«Agrupar: Por disparador» frames the automations too**, by what starts each; one with several kinds of trigger goes in
  «Varios disparadores».
- Asked where a record comes from, Boni and the assistants name the automation that made it or proposed it. Before, they
  said it was you when you had started it or accepted what it asked. The same for what waits in the Bandeja.
- **A step pressed in «Publicar» opens also with «Ejecuciones» in front.** The screen closed and nothing showed; now it
  goes to the editor's tab with that step open.

## 2026-12-25 (sixty-eighth) — server 0.8.144 · Boni desktop 0.4.109 · Boni Calendar desktop 0.8.38 · Boni Android · Boni Calendar Android

What it brings is, above all, opening and searching the collections without network, limits by field and by record in
«Quién llega», «Dónde has estado», the first thing Boni records by itself once it is turned on, accepted invitations that
follow their changes, and many faults mended on the phone, in the mail and in what the assistants understand by a name.

Needs:
- In this order: the server, Boni's desktop app and Boni Calendar's, and both Android apps, all on the same day.
- **It goes straight over 0.8.143 (release 67).** From an earlier one it was not tried.
- The apps go straight to these from the ones of release 60, 66 or 67, with nothing in between. Until they are updated,
  those work with this server, keep nothing for working offline, and show neither «Partes…» nor «Dónde has estado».
- What waits until every app is updated is the same as in release 67: «Al cambiar», «Al abrir», the blocks fed by an
  automation, the names given to tables and «Paquetes», which an app before release 62 may spoil.
- The server, 0.8.144. From «Ajustes → Servidor», also on the phone, or by asking an assistant for it, with the owner's
  one-time code. No copy by hand, because the piece copies the databases with the server stopped. Its image takes more
  space than the one before (about 120 MB), for what reads the closed months of «Dónde has estado».
- Its first start adds the tables of what is recorded, the ones of the limits by parts and a column to the rules of what the
  models see. None of the owner's data changes, and it starts as any other day.
- **A script that shares its key with an assistant stops with «mcp-only»**, from the first time the assistant uses that key.
  Give the script its own, made with `node src/cli.ts token <name> <device> --app`. The assistant goes on as it was. Going back
  to 0.8.143 does not open the key again.
- **A rule or a limit whose column had changed closes at once.** One of «Partes con otro nivel» whose column was deleted, is
  in the trash or stopped being a list now hides its whole collection from the models, or opens nothing, and its window says
  so. Until this release it had stopped hiding, in silence.
- In release 67 a level of «Quién llega» could be got round by calling the collection another way («Nota» for `nota`): a
  connected assistant at «Lee» could rename the collection, save a view of it or show its notes in the tree, and an
  automation could leave a card in the Bandeja. No record was changed or read past its level, and all of it can be undone.
- The seven days of the history go on as they were: this release neither starts them again nor needs them ended.
- **Going back to 0.8.143 is possible at any time**, and nothing written is lost. What changes
  while it runs is this:
  - it knows nothing of the limits by parts, so a field or a record hidden from an assistant, an automation or the mail is
    read again; they are kept, and hold again when this release is back. The levels of whole collections do hold there. To
    keep a part hidden, set the whole collection to «Nada» for that one before going back;
  - a rule of «Partes con otro nivel» stops hiding again if its column changes there;
  - what «Dónde has estado» has in the server is kept. The phone keeps for a day what it goes on recording; after that it
    stops, and what it had not sent is lost: turn it on again once this release is back;
  - an app of this release goes on showing without network the copy it had, with its date, and brings it up to date when
    this release is back;
  - a card with the change of an accepted invitation does nothing when it is accepted, and goes on waiting.
- To go back to Boni desktop 0.4.108, turn off «Disponible sin conexión» in «Ajustes → Tus datos» first, or sign out. That
  version knows nothing of the copy for working offline and would leave it on the computer's disk.
- Boni desktop 0.4.109 and Boni Calendar's 0.8.38, after the server, with one button: «Actualizar», in Boni's «Ajustes →
  Escritorio». An AppImage goes on being replaced by hand.
- Boni Android 0.2.624 and Boni Calendar's 0.1.229, from main, through Obtainium, on the same day. Boni for Android asks
  for the phone's location only when «Dónde has estado» is turned on.

Not verified: the apps on a real phone, and so what a day of recording costs in battery; a real model; a real mailbox; the
owner's own store and disk.

What it brings:
- **A level for one field, or for some records, of a collection** (task 283, the rest of the fourth part of «Datos»). In Ajustes →
  Privacidad, «Quién llega» has a button «Partes…» for each assistant, automation, extension and the mail. There you choose
  a field, or the records that match a filter, and give it «Nada», «Lee» or «Propone». Nobody has any until you add one.
  - With «Nada», for that one the field or the records do not exist: not in a search, a filter, a sum, a chart, a
    function, an error or the Bandeja. Nor does it read your conversations with Boni or the extensions' own records,
    which may tell of it, and a page's block that uses it says only its kind.
  - An assistant with a part limited can no longer change that collection's columns. The list says so.
  - For the mail, a field at «Nada» is left empty, and a mail that matches the filter is not saved: it stays in your mailbox.
  - If the column of a filter is deleted, or made another kind, or loses the option the filter asks for, that part limits
    every record until you edit it or remove it, and the list says so.
  - The limits go with what you duplicate, reorganise, export or install again.
- An assistant is no longer told that a name is taken when the collection that has it is hidden from it.
- A package removed and installed again keeps the levels you had given its automations.
- An image whose address a model hides under a name elsewhere in a note becomes a link, as the other images a model adds.
- The key of an assistant made without a scope opened every route of the server, the one that sets these limits among them.
  From the first time an assistant uses it, it is good for its tools alone. All its tools go on working.
- «Dónde has estado», the first thing Boni records by itself (Datos D5): turned on in Boni for Android, Ajustes → Privacidad →
  «Lo que Boni recoge solo». Nothing is recorded before that, and the AI sees none of it unless he says so there.
  - In Boni Calendar, at the left of each day: a block for each stay and a line for each trip. A click gives the place a name
    or makes an event of it; «Dónde has estado», under the calendars, hides it.
  - In Privacidad: how many points there are, how much is kept, and «Borrar un tramo», which can be taken back for 30 days.
- A connected assistant has a new tool, `timeline`: what there is between two days, of the calendars, the collections with a
  day and what Boni records, only what it may read.
- A collection's page has two more tags where its fields fit them: «Lugar» (latitude and longitude) and «Personas» (who).
- **Your collections and pages open and are searched without a connection**, in Boni on the desktop and on Android. Try
  it: with the app open once and up to date, turn the network off, open a collection you had not opened, one of its rows
  and another page, and look for a word of a note with Ctrl+K. A line says from when what you see is («Guardado en este
  equipo hoy, 18:40»), and what is not there says «No está en este equipo».
- **Ajustes → Tus datos → «Disponible sin conexión»** says when it was last updated and what it takes, and lets you take
  a collection out of that device. It is on by itself; a browser or a shared device keeps nothing, and signing out, there
  or from another device, erases it, also from the files on the disk.
- Making or deleting a row without a connection is the next part: for now it still says that nothing was done.
- An event accepted from an invitation follows it: when whoever sent it moves it, renames it or calls it off, a card
  waits in the Bandeja with how it is and how it would be, «Cambiarlo» or «Quitarlo» and «Dejarlo como está». Nothing in
  the calendar changes without that yes, and «Deshacer» takes it back.
- An invitation that ends another day keeps the day it ends, and one that repeats is saved as its series, every day of
  it, with one «Aceptar». Where the collection has no place for it, the card says so before.
- An event accepted before this version from an invitation that repeats becomes its series, with the same yes, once
  whoever sent it sends it again.
- What he changed himself stays: his own hours, a day he moved or took out, a series he ended earlier.
- Not covered: a change of only the place or the video call's link.
- A bank line in another currency is no longer joined with an expense noted in euros with the same figure: it comes in as a
  movement of its own, in its currency, and the import's report says which note it was not joined with («OTRA MONEDA»).
  Those joined before stay as they are.
- A value deleted from a list comes back with «Deshacer» also when the list was changed in something else afterwards.
- «Calcular» at the foot of a table says «—» for amounts in several currencies, as it already did when each amount
  carries its own.
- Horizontal bars with negative values only go from the largest to the smallest, and «Resto» gathers the smallest.
- On the phone, a row ticked in a list sorted by its box stays where it is until you press outside the rows.
- **Boni and Boni Calendar on Android no longer close when the phone takes their memory back.** The system ends now and
  then the process that draws the page, and the whole app went with it. Now the page is opened again when you look at it,
  with what a notice or a shortcut had asked for.
- **Boni Calendar with the phone on its side, or on a tablet:** the bar, the menus, the sidebar, the detail and Settings
  are for fingers, and the week keeps its seven columns. The name and the address of an external calendar take the whole
  line on the phone.
- **Boni on the phone:** a collection's view settings, its order and its filters open as sheets from below, and a filter's
  parts are read whole. So are the models' names in Ajustes → Modelos.
- Mail: «Leer correo» and your own automations that start with a mail no longer stop, without a word, when the
  collections marked before it became an automation are deleted or archived. Boni no longer says it saved the mail's
  guide or its collections where nothing reads them: it sends you to the automation.
- A message to Boni is no longer refused with «Al abrir» or the rows of a chart's point open beside it.
- An expense that waited to be written is kept until it can be, also when the money could not be read meanwhile.
- An assistant that writes «efectivo» uses your «Efectivo» instead of adding a second option, and can add an option to
  a property that comes from another collection.
- Automations: a date a week or a month away that falls in the hour autumn repeats takes the first of the two, as the
  calendar does.
- The export's tables write a title that starts like a formula as text in every column.
- Boni Calendar on the computer: a notice of an event whose place has signs such as `&` or `<` shows them as they are,
  and clicking it opens the event also when it has been there for a while.
- Unlocking a private collection and the levels of its parts can be used with the keyboard alone.
- «Relacionado» asks only the collections that point at the record.
- About a thousand lines that nothing used are gone, the calendar's «Abrir nota en Obsidian» among them.
- **Boni and Boni Calendar on Android do not blink for ever.** If the phone keeps closing the app's screen (three times in
  two minutes, usually for lack of memory), it stops reopening it and says so, with «Volver a abrir».
- **Boni Calendar's month with the phone on its side** shows each day's events, in three weeks at a time, instead of only
  «+4 más» in six. Swipe up or down for the rest of the month; upright it is whole, as before.
- On the phone, a collection Boni filters («enséñame los libros leídos») shows only those rows, as on the computer, with
  the bar that says the filter, takes it off or keeps it in the view. Before, the phone said it was filtered and showed
  the whole list.
- On the phone, a tap on a figure of a page chat's answer lists the rows it was read with, not the ones of what the page
  has chosen now.
- On the phone, a search in a large collection that loses the connection asks once and offers «Cargar el resto»,
  instead of asking without rest.
- **Boni knows your automations on the screen, as it knew the flows of before.** With «Señalar» (`Ctrl+Shift+E`) you can
  point at an automation on the map, or at a step or the trigger of its canvas, and ask «¿qué hace esto?»: Boni gets its
  name, whether it is on, what starts it, its collections and its steps. The one open in the editor goes with your
  message too, as you have it there, published or not. A question of an automation in the Bandeja says which one asks.
  Nothing of a collection closed to the AI is said, nor the rules and examples of «Leer correo», which quote your mail.
  - Ask Boni to open an automation, or to show it on the map, and it does.
  - «Ver en el mapa» works on an automation, from its row in the list and from «⋯» in its editor, once it is published.
  - Searching or filtering «Automatizaciones» now leaves automations out of its «Mapa» too, not only flows.
- Nothing changes in how automations run. The plan for removing the old engine was corrected: as written it would have
  stopped the new one.
- On the phone, what you write in a page's «Chat» block opens its conversation in «Boni», where the answer comes; Back
  returns to the page. Before, the page stayed as it was and nothing said where the answer was.
- What you write in a page's «Chat» block stays there when it could not be sent, on the computer too.
- **A copy of an automation that came in a package is still treated as someone else's text by the AI.** With «Duplicar»,
  the copy is yours (it stays when you remove the package), but what it says was written by whoever made the package, so
  what Boni sees of it on your screen counts as text from outside, as it does with the original. A copy you made before
  this version does not remember it: duplicate the original again if you want it to.
- A name said to Boni or to another assistant is understood the same way everywhere: «en curso», «EN CURSO» and
  `en_curso` are your «En curso», for options, properties, collections and the notes a relation points to. When it may
  be several, the assistant is told which ones and nothing is written, where before it could take the first.
- What you let an assistant or an automation do in a collection holds however it calls the collection.
- A filter of an assistant for «Te» no longer brings the ones with «Té» too, and a condition of an automation or a page's
  control finds «Leído» when it is given «leido».
- An assistant can no longer make a second collection, property or option whose name differs from one of yours only in
  capitals or accents. The same goes for an option typed in Boni Calendar.
- What an assistant asks for that is refused halfway leaves no new option behind.
- When the server fails (a full disk, for example), the app and the assistants are told that, not that what you wrote is
  not valid.
- A day that does not exist, such as 30 February, is refused wherever a day is taken: in a proposal, a button, a step of
  an automation, a chart's period and what a model reads in a mail. Before, some places moved it to March.
- On the phone, a page's button whose action or flow answers, asks, waits for a «Sí» or fails opens its conversation in
  «Boni»; Back returns to the page. If you are already somewhere else, or writing, a notice with «Abrir» says it
  instead. Before, nothing on the page said it.
- On the phone, «Abrir» in the notice that Boni has answered opens that conversation from any tab.
- **A limit no longer opens by itself when its column changes** («Partes con otro nivel», what the models see of a
  collection). If the column a rule asks for is deleted, made another kind, or loses the option the rule asks for, a rule
  that hid some items now hides them all, and one that opened some opens none, until you change that condition or remove the
  rule. The list of rules says so under each one. Before, the rule stopped matching in silence and the models could read
  those items.
  - «Deshacer» of the change, or the column out of the trash, and the rule works as before. Making the column of its first
    kind again by hand, or the option again with the same name, does not: the items no longer hold what they held.
  - A rule that asks for «no está vacía» closes too when an option some item had is taken out of the column's list.
  - All of this holds for the limits of «Partes…» in Ajustes → Privacidad too; a column in the trash counts as deleted.
- «Cambiar tipo» is also in the menu of a column that links to other items, and works while the column is empty. With links
  in it, it says to empty it first. Before, the server refused it even when it was empty.
- **What an automation from a package says is treated as someone else's text where the AI reads it**, not only on the
  screen, and the same for a copy of it. What it saves, answers, asks or shows with its own words, or gives back to one of
  yours that calls it, is kept as text from outside, and the assistants you connect are told that its steps were written by
  someone else. Yours do not change.
  - You ask Boni to run one as always, by the words of its name: Boni is given only those you say, and the card you
    confirm shows its whole name and every field.
  - Not covered: the text such an automation puts in a page's control, and the instructions of its AI steps, which the
    model follows and you see before you publish it.

## 2026-12-25 (sixty-seventh) — server 0.8.143 · Boni desktop 0.4.108 · Boni Calendar desktop 0.8.37 · Boni Android · Boni Calendar Android

What it brings is, above all, who reaches each collection and up to where, said by you for each assistant and automation;
saves that no longer wait for a slow disk; and many small faults found by trying Boni until it broke, on the desktop, on the
phone, in money and tables, in the mail and in the search.

Needs:
- In this order: the server, Boni's desktop app and Boni Calendar's, and both Android apps, all on the same day.
- **It goes straight over 0.8.142 (release 66)**, and also over 0.8.136 (release 60), 0.8.140 or 0.8.141. Coming from one of
  those three, what release 66 says under «Needs» about the history's move holds here too.
- The apps go straight to these from the ones of release 60 or 66, with nothing in between. Until they are updated, those
  work with this server, and do not show «Quién llega».
- What waits until every app is updated, also those of a computer or a phone used little: «Al cambiar», «Al abrir», the
  blocks fed by an automation, the names given to tables and «Paquetes». An app before release 62 shows a page with them
  empty, and what is written in it there replaces the page.
- The server, 0.8.143. It replaces any from 0.8.133. From «Ajustes → Servidor», also on the phone, or by asking an assistant
  for it, with the owner's one-time code. No copy by hand, because the piece copies the databases with the server stopped.
- Its first start indexes the search again: under a second with 1,500 people and 120 pages. Coming from 0.8.142 nothing else
  is moved, and it starts as any other day.
- **The seven days of the history go on as they were**: they count from the first start with 0.8.140 or later, and this
  release does not start them again. At their end, at night, the old form is emptied; from then on there is no going back to
  0.8.139 or before.
- **Going back to 0.8.142 is possible before and after that night**, and nothing written is lost. While 0.8.142 runs it
  knows nothing of «Quién llega»: every assistant and automation reaches what it did before, and one left at «Nada» reads
  and writes again. The levels are kept and hold again when this release is back. To keep one out there, close the
  collection to the AI in «Privacidad», turn the automation off, or revoke the assistant's token before going back.
- What is written while 0.8.142 runs is searched as there, also once this release is back, until it is edited: a phone or a
  web may not be found.
- Before the update, answer what a conversation has asked and is waiting for: 0.8.142 keeps it only in memory, and it is
  lost this once. From this release on it waits through a restart. One that waits here does nothing in 0.8.142, and
  goes on again when this release is back.
- Going back to 0.8.141 or before, also what release 66 says to undo first.
- Boni desktop 0.4.108 and Boni Calendar's 0.8.37, after the server, with one button: «Actualizar», in Boni's «Ajustes →
  Escritorio». Until then an amount in another currency is shown without saying which, and the small window of notes of
  Boni Calendar may leave behind what is typed just before closing it. An AppImage goes on being replaced by hand.
- An open page moves by itself with what changes elsewhere only with the server and the app of this release together.
- Boni Android 0.2.604 and Boni Calendar's 0.1.220, from main, through Obtainium, on the same day.

Not verified: the apps on a real phone; a real model; a real mailbox; the owner's own store and disk, and so how much quicker
the saves are there.

What it brings:
- **Who reaches each collection, and up to where** (task 266, fourth part of «Datos»). In Ajustes → Privacidad each collection
  has «Quién llega»: the assistants connected to Boni, your automations, the extensions and the mail, each with its level:
  «Nada», «Sabe que existe», «Lee», «Propone», «Escribe» or «Administra». Everyone starts as they were.
  - With «Propone», what an assistant wants to change waits in the Bandeja, saying who proposes it, and an automation asks
    before it saves.
  - An automation that calls another, or an assistant that tries one, lends it no more than it has itself.
  - What the AI sees of each collection stays as you left it, and is the most a connected assistant can reach.
- An image that was already in a note stays an image when an assistant's change to that note is accepted.
- **The levels of «Quién llega» hold by every way in.** An automation's «Acción de Boni» and «Función», an automation run
  again after you lowered its level, and the copy «Duplicar» makes keep to it. At «Sabe que existe» an assistant is no longer
  told of a record by its id or among the latest changes, and at «Nada» everything answers as if the collection were not there.
- Privacidad also lists what an «Acción de Boni» reaches.
- Saving is quicker on a slow disk. The first save after each pass to the disk, every fifteen seconds, waited for it, up to
  a second and a half on a NAS; now about one save in 130 does. What was saved still reaches the disk within some fifteen
  seconds, now also when little was written. «Ajustes → Servidor → Medidas» says how many saves were slow each day.
- **The first key after coming into a text is never lost** (task 271): with ↓ from a page's name to its text and End, Home
  or an arrow at once, the caret sometimes went back to where it was, and what you typed next went to the wrong place in
  the line. Now that key always does its work. No letter was lost before, only put where it should not be.
- «Buscar» finds more of what is written: a phone (with or without its spaces and its country), an address, a web, and
  every word of a page, the ones after a line break and inside code too. A word said many times in conversations no
  longer hides the notes that have it.
- The copy of «Tus datos», imported on another server, brings back the pages, the conversations, what Boni remembers and
  the extensions: until now they were in the zip and the import refused them. In the zip, a note that shows a file leads
  to it, and the README says what is not there (automations, settings and the trash).
- An image that first came without its extension, or from a mail that called it something else, is shown in the page
  instead of a card; `.avif` images too.
- In a browser, loading the page again or closing the tab while a file is still going up asks first. A pasted file is
  no longer cut at thirty seconds on a slow connection, and an attachment that could not start no longer holds the
  conversation's messages.
- Automations, small faults: reloading right after choosing a template of «Nueva» keeps its steps on the canvas and makes
  the automation once; a question that asks for a file is answered from the Bandeja and from «Ejecuciones» too, also when
  its conversation was deleted for good; two cards that name the same proposal each keep their own word; a shared
  device no longer shows, in a page's chat, the card of a question that only a personal device answers.
- **Nothing written on the desktop is left behind** (task 280). What was typed in the small window of a note in Boni
  Calendar just before closing the calendar, with «Seguir en segundo plano» off, was lost; now it is saved. What was typed in it
  without connection stayed on the computer; now it goes when the server is back or when the calendar starts again. And
  with Boni only in the tray, what was written without connection goes without opening its window.
- **Signing out leaves nothing of the account** on the desktop: Boni's widgets, the small window of a note and the
  copies of opened attachments go with it, and Boni Calendar signs its small window of notes out too, so the next account
  is asked for its own password there. What was not sent yet waits, unseen, for its account.
- A window whose page fails is loaded again by itself; before, it stayed blank until quitting the app. After a suspend or
  a change of network, both apps notice within about a minute that the live connection is dead (Boni took seven). Boni
  Calendar no longer opens on a screen that is not there any more.
- Editing a cell of the column a table is sorted by no longer sends its row away from under the next click: the rows stay
  where they were seen while the table is used, and are put in order when you press anywhere else.
- A value deleted from a list comes back with «Deshacer» also when one of the rows that had it was edited afterwards: that
  row keeps what was written in it.
- Money says its own currency: a statement's movement kept in another one, and a page's numbers and charts, which go by the
  currency most of their rows are in and say how many they leave out («sin contar 2 en otra moneda»).
- In «Descargar .zip», the columns of each CSV are called as in the table.
- A chart filtered by a group of categories («comida») follows it when all its categories are renamed to a new group; taken
  into a group that was there already, it stays as it was.
- A ring («Anillo») whose values are all negative is drawn.
- A question or a confirmation waiting in a conversation outlives a restart of the server: update it with the card there,
  answer later, and the turn goes on. It waits seven days instead of half an hour.
- A «Sí» to a confirmation older than five minutes does nothing and brings the card back to look at again, saying so. If what
  it was going to touch has changed or is gone, the turn ends and says that it did not do it.
- An answer given on a shared device goes on with what that device may do, never with more.
- A «Sí» is to what the card said: a proposal of the Bandeja that was corrected since is not accepted, and the
  turn says that it changed.
- What Boni saves by itself from the mail, with a collection's «Crear» in «Sí» in «Leer correo»:
  - a reply that says the same again, or a mail read again («Volver a leer», a reading cut half way), no longer makes a
    second row, also when you had deleted the first; a reply that moves the day, or moves it back, comes as a card
    instead of a second row, and so does another thing whose title is only alike;
  - a «Sí» you take back, an automation you turn off, or «Solo conocidos» ticked, while it is running stops at once: what is left is asked.
- «Solo conocidos» counts what you really did: a card you accepted and then undid, corrected or deleted, and one whose
  day or any other value you corrected, no longer make a sender known; nor does what was saved without asking you. With «Ejemplos» in the «Lectora», each sender has
  its own count again, and the reader is told what that sender already has waiting, which it never was.
- What Boni counts of your answers: correcting one row of a mail no longer counts against the others; «Deshacer» of a
  «Rechazar» takes the «No» back; «Ya lo hice», «Enlazar» and the time Boni itself suggested are not corrections.
- The mail's review suggests leaving a whole domain unread only after two of its senders: three refused from one person
  no longer suggest it for everybody at the same provider.
- «Ajustes › Decisiones» no longer shows «Solo» for the mail once «Leer correo» is an automation, where it did nothing;
  with «Aprender» off, a suggestion already waiting in the Bandeja is not shown. On the reading of before («Volver al
  formato anterior»), «Solo» accepts only mail your provider authenticated: choose it in «Ajustes › Correo»,
  «Autenticación»; until then everything waits for you.
- **Boni on the phone, fixed where the hand met it.** «Probar» of an automation asks its fields in a sheet that stays over the
  keyboard; the buttons of its runs, its tabs, its switch and the options of a question are as tall as a finger, and its
  name is read whole; two quick taps no longer zoom its canvas. A page's button with a long name takes the lines it needs, and one just pressed no longer leaves a
  handle over the one before it. The options of a question are read whole in the Bandeja and in the conversation. In
  «Apuntar gasto» the list of categories is seen with the keyboard up, and with the phone on its side a field is still
  seen. «Auditoría» uses the width of the screen.
- **A shortcut on the phone's home screen saves once.** When Android had ended Boni in the background and it was opened
  again from the recent apps, the shortcut it had last been opened with was done again: one that saves an expense saved it
  twice. And a shortcut or a notice pressed with Boni ended now does what it says, instead of only opening the app.
- **Boni Calendar on the phone:** Android's Back closes an open menu and the calendars' drawer instead of leaving the app;
  the drawer, the search and the colours are for fingers; the time zone over the hours is read whole; and an event being
  written with the phone on its side is seen. The event of an old notice no longer opens again from the recent apps.
- An open page shows by itself what changes elsewhere: with «Gastos» open on the computer, an expense added on the phone
  moves its numbers, bars and charts, its blocks with data from an automation, and the list of what a number counts, in
  a few seconds. Before, only the tables did. It asks only for what changed and only while the page is in sight, it
  never moves the line being written, and with words of a number selected it waits.
- To try: the page open on the computer, an expense added on the phone, without touching the computer.
- Still only when the window comes back to the front: numbers over Boni's own records (runs, mail, changes), and in the
  money's charts the new name of a person or a project.
- External calendars, at the right hour and once: events from Outlook and Exchange are no longer an hour or more off, a
  meeting that repeats keeps its hour when the clock changes, and an event that its service moved or cancelled is no longer
  shown twice. When the service fails, or answers a page that is no calendar, the last good copy stays, also after the
  server restarts.
- Reminders: one that was due while the computer slept, the phone was off or the app was closed shows on coming back,
  if its event has not ended, and never twice. A calendar that fails or is slow no longer takes away its own reminders or
  the others', and an event moved in an external calendar reminds at its new hour with the apps closed.
- An event of yours linked to one of an external calendar keeps that calendar's reminder, goes back to its own hour when
  the other one is gone, and is no longer twice in a card of the Bandeja.
- Invitations by mail: one sent again takes the place of the proposal that was waiting, also under another title, and
  one that is called off takes it away. What you had already accepted stays as it is.

## 2026-12-24 (sixty-sixth) — server 0.8.142 · Boni desktop 0.4.107 · Boni Android

What it brings is, above all, automations shared, installed and taken away as a package; notes and pages that lose nothing
of what is written without connection or in two places; and an assistant that learns nothing, by trying automations, of
what is closed to it.

Needs:
- In this order: the server, Boni's desktop app and Boni Calendar's, and both Android apps, all on the same day. «Paquetes»
  needs the server and Boni's app of this release together.
- **It goes straight over 0.8.136 (release 60), 0.8.140 (release 64) or 0.8.141 (release 65)**, and nothing in between has
  to be installed first. From release 65, Boni Calendar does not change: its desktop 0.8.36 and its Android 0.1.209 stay.
- **Whoever has release 65 does well to install this one soon**: there, typing in a note opened again while its last save has
  no answer yet can, rarely, lose what was typed; the note's «Historial» keeps it.
- What waits until the server and every app are updated, also those of a computer or a phone used little: «Al cambiar», «Al
  abrir», the blocks fed by an automation, the names given to tables, «Paquetes», and of the automations' steps «Llamar
  automatización», «Esperar», «Por tandas», «Falla una automatización», «Cuando cambia una colección», «Al subir un
  archivo», «El asistente» and «Funciones». An app or a server before release 62 shows a page with them empty, and what is
  written in it there replaces the page.
- Coming from 0.8.136, one thing to look at before the server, in the automations already published: a field set as «Fijo»
  and left blank under «Modificar» or «Crear o modificar», when the field is not a text. In 0.8.136 it fails and changes
  nothing; from 0.8.137 it **empties that field** in each row it modifies. If the blank was an oversight, write the value or
  take the field out, and publish, before updating.
- The server, 0.8.142. It replaces any from 0.8.133. From «Ajustes → Servidor», also on the phone, or by asking an assistant
  for it, with the owner's one-time code. No copy by hand, because the piece copies the databases with the server stopped.
  Over 0.8.136 it takes about 65 MB more of memory.
- **Coming from 0.8.139 or before, the first start moves the history to its new form, by itself**, with free disk for
  twice the store; without it, or if the day's copy is being made just then, the server works the same and tries again
  every hour. First it copies the whole store, and while it copies the apps get no answer: seconds on a fast disk, some
  minutes on a slow one. Then it converts and compares while it answers. Until that ends, best not to restart it; if it
  is cut, it goes on where it was. Coming from 0.8.140 or 0.8.141 that is done already, and it starts as any other day.
- **Seven days after that move, at night, the old form of the history is emptied** (decided 2026-12-24), after another copy
  of the store; the next restart after that makes the store smaller. Until then it takes up to half as much again. The seven
  days count from the first start with 0.8.140 or later: installing this one over those does not start them again.
- **Going back to 0.8.139 or before, 0.8.136 included, is possible until that night, and not after it.** Once emptied they
  show the rows without their history and cannot save anything: what is left is the copy made just before, kept 30 days,
  without what was written since. **Going back to 0.8.140 or 0.8.141 is possible before and after that night**, but
  0.8.141 makes no daily copy of the account, and its «Comprobar registro» gives an error, until this one is back. What a
  package installed stays in any of them as it is, only without «Paquetes» to take it away.
- Before going back to 0.8.140 or before, with this release still running: turn off the automations that start with «Cuando
  cambia una colección» or «Al subir un archivo», unmark «El asistente» and take the functions out of those that call one,
  also in those a package brought, and publish; and answer the «Dos valores a la vez» of the Bandeja.
- Before going back to 0.8.139 or before, also: «Ninguna» in «Al cambiar» of each control and in «Al abrir» of each page
  (only for 0.8.136), «Una colección» in the blocks fed by an automation, no name in the tables, and turn off the automations
  with «Llamar automatización», «Esperar», «Por tandas» or «Falla una automatización», answering first what one of them asks.
- An assistant's token made with `--scope` opens only `/api/mcp` from now on: a script that uses one on another route gets a
  403 and needs a session of its own. One made without `--scope` still opens everything, so make an assistant's with one.
- Automations converted from flows that were run by asking Boni need «El asistente» marked once, and published.
- After the update, coming from 0.8.138 or before, mail lost in the last 30 days is read by itself, within the day's limits.
- Boni desktop 0.4.107 and Boni Calendar's 0.8.36, after the server, with one button: «Actualizar», in Boni's «Ajustes →
  Escritorio». An AppImage goes on being replaced by hand.
- Boni Android 0.2.590 and Boni Calendar's 0.1.209, from main, through Obtainium, on the same day.

Not verified: the apps on a real phone; a real model; a real mailbox; the owner's own store and disk, and so how long the
copy at the first start takes there.

What it brings:
- «Paquetes», in the «⋯» of «Automatizaciones»: share automations as a file. «Crear paquete» takes the automations and
  pages you choose with the collections and functions they need, never a row of yours, and shows what goes in it before you
  save it. «Instalar paquete…» shows all it will do before doing it, and what it brings does nothing until you publish it.
  «Quitar» takes it away, with «Deshacer», except what something else of yours uses, which stays and is named.
- An automation can go in a package as a template: «Nueva» offers it while the package is installed.
- Ajustes → Extensiones is gone: the mail's switch, what was proposed and going back to a version are in «Paquetes» too.
  On the map, «Por paquete» groups the mail as «De Correo», its automations included, and each installed package.
- Not yet: updating an installed package (installing it again makes another copy, and it says so), and the
  reconciliation as a package.
- **Notes and pages were tried until they broke** (task 267): hundreds of invented lives of three windows and the
  assistant writing the same notes and pages, with the connection coming and going, answers lost and the app closed in the
  middle. What it found is put right:
  - Opening again the note you are writing, on a slow connection, no longer loses what you type meanwhile.
  - When the assistant adds something at the end of a note while you are writing its last paragraph, that paragraph no
    longer stays twice. Nor does one moved in one window and gone on with in another, nor what you wrote in a page whose
    save got there without its answer.
  - An open note shows what changed elsewhere as soon as the connection is back.
  - With a server that does not answer, what you write is on the device after two seconds, not thirty.
  - A browser with no room left to keep what you write offline says so, instead of saying that it is kept.
- Deleting a conversation where an automation waits for an answer no longer hides its question: it goes to the Bandeja, and
  the notice says so. The automation goes on waiting. Restored, the conversation shows how each one stands by then.
- «Publicar» is stopped when a saved function that the automation calls changed since the screen was opened: it says which
  one and shows the screen again, with what changes.
- What an automation offers to choose from, read from a collection that is closed to the models while it waits, reaches no
  model afterwards.
- «Comprobar registro» says it when it could not be checked.
- «Paquetes»: a package made to deceive is refused. One that names a collection or an automation it does not bring, passes
  for a collection of Boni's, hides text in a name or nests without end is damaged, and nothing of it is installed. A
  large one no longer stops the server for minutes: the limit of a file is now 1,000,000 characters.
- «Instalar paquete…» also says what the buttons of each page change, and when an automation uses a «Acción de Boni».
- «Crear paquete» leaves out the tests of your functions, and the senders and sample mails of a copy of «Leer correo», and
  says so.
- «Quitar» works when you put one of the package's collections inside another.
- **What the AI may not see is no longer told by a test.** An assistant connected to Boni that tried an automation was told
  how many rows each step gave, also of rows kept from the AI: by asking again and again it could work out what they
  hold, even of a collection it does not see when one it sees points to it. Its tests and proposals now leave those rows
  out. Yours, in the app, read everything as before.
- **«Solo sabe que existe» says less to connected assistants.** They no longer find such a note by a filter, by its words or
  by its title; they still see that it is there when they list the collection. Boni's own assistant works as before.
- **A search by an assistant no longer comes back empty** when many notes it may not see match the same words.
- **An extension an assistant proposes is tried without the rows the AI does not read.** The try that comes with the
  proposal could answer the assistant with values of a collection left at «Solo sabe que existe». Now those rows are not
  there for it, nor in what `extensions_run` tells it. An active extension still works on everything it is allowed.
- **An assistant's token opens only the assistants' door.** A token made with `--scope` was held to it in Boni's tools for
  assistants, but the server's other routes took it for one of your devices: they gave it every collection, private ones too.
  Now it is good for the tools (`/api/mcp`) and nothing else. Boni, its apps and its scripts never used one elsewhere; a
  script of yours that does now gets a 403 (`mcp-only`) and needs a session of its own.
- A server gone back to, over a store that a newer one has opened, still makes the day's copy, and «Comprobar registro»
  answers there. It holds from this release on: going back to 0.8.141 has neither.

## 2026-12-24 (sixty-fifth) — server 0.8.141 · Boni desktop 0.4.106 · Boni Calendar desktop 0.8.36 · Boni Android · Boni Calendar Android

What it brings is, above all, automations that start when a collection changes or a file is uploaded, and that the
assistant runs when it is asked; functions saved once and templates; and what two write at once, joined field by field.

Needs:
- In this order: the server, Boni's desktop app and Boni Calendar's, and both Android apps, all on the same day. Boni
  Calendar matters more than other times: with one from before, on a very slow connection, an event changed twice in a row
  can, very rarely, take back what another changed.
- **It goes straight over 0.8.136 (release 60) or 0.8.140 (release 64)**, and nothing in between has to be installed first.
- What waits until the server and every app are updated, also those of a computer or a phone used little: «Al cambiar», «Al
  abrir», the blocks fed by an automation, the names given to tables, and of the automations' steps «Llamar automatización»,
  «Esperar», «Por tandas», «Falla una automatización», and the new «Cuando cambia una colección», «Al subir un archivo», «El
  asistente» and «Funciones». An app or a server before release 62 shows a page with them empty, and what is written in it
  there replaces the page.
- Coming from 0.8.136, one thing to look at before the server, in the automations already published: a field set as «Fijo»
  and left blank under «Modificar» or «Crear o modificar», when the field is not a text. In 0.8.136 it fails and changes
  nothing; from 0.8.137 it **empties that field** in each row it modifies. If the blank was an oversight, write the value or
  take the field out, and publish, before updating.
- The server, 0.8.141. It replaces 0.8.140 or 0.8.136, or any from 0.8.133. From «Ajustes → Servidor», also on the phone,
  or by asking an assistant for it, with the owner's one-time code. No copy by hand, because the piece copies the databases
  with the server stopped. It takes about 65 MB more of memory.
- **Coming from 0.8.139 or before, the first start moves the history to its new form, by itself**, with free disk for twice
  the store; without it nothing is moved, the server works the same and tries again every hour. First it copies the whole
  store, and while it copies the apps get no answer: 6 seconds with an invented store of 1 GB on a fast disk, and some
  minutes on a slow one. Then it converts and compares while it answers. Until that ends, best not to restart it; if it is
  cut, it goes on where it was. Coming from 0.8.140 that is done already, and it starts as any other day.
- **Seven days after that move, at night, the old form of the history is emptied** (decided 2026-12-24), after another copy
  of the store; the next restart after that makes the store smaller. Until then it takes up to half as much again. The seven
  days count from the first start with 0.8.140 or with this one, whichever came first: installing this one over 0.8.140 does
  not start them again.
- **Going back to 0.8.139 or before, 0.8.136 included, is possible until that night, and not after it.** In those seven days
  they open the store, write in it and undo, and this release takes in what they wrote. Once emptied they show the rows
  without their history and cannot save anything: what is left is the copy made just before, kept 30 days, without what was
  written since. **Going back to 0.8.140 is possible before and after that night.**
- Before going back to any of them, with this release still running: turn off the automations that start with «Cuando cambia
  una colección» or «Al subir un archivo» (what changes meanwhile starts them when this one is back), unmark «El asistente»
  and take the functions out of those that call one, and publish, because an earlier server does not run them; and answer the
  «Dos valores a la vez» of the Bandeja, whose «Aceptar» does nothing there.
- Before going back to 0.8.139 or before, also: «Ninguna» in «Al cambiar» of each control and in «Al abrir» of each page
  (only for 0.8.136), «Una colección» in the blocks fed by an automation, no name in the tables, and turn off the automations
  with «Llamar automatización», «Esperar», «Por tandas» or «Falla una automatización». Answer first what an automation called
  by another asks: that server fails it, and the one that called it waits until «Cancelar la espera». A run halfway through
  «Esperar» fails there too.
- Automations converted from flows that were run by asking Boni need «El asistente» marked once, and published.
- **After the update, mail lost in the last 30 days is read by itself**, coming from 0.8.138 or before: what no model could be
  asked about, or what a restart cut. Its cards arrive in the Bandeja at the next checks, within the day's limits.
- Some minutes after the update, «Ajustes → Servidor → Medidas», «Copias», says whether each copy would come back whole. A
  copy is of use only with its key: keep both `backups/` and `secret.key` somewhere that is not the server too.
- Boni desktop 0.4.106 and Boni Calendar desktop 0.8.36, after the server, with one button: «Actualizar», in Boni's
  «Ajustes → Escritorio». They replace 0.4.98 to 0.4.105 and 0.8.30 to 0.8.35. An AppImage goes on being replaced by hand.
- Boni Android 0.2.586 and Boni Calendar Android 0.1.209, from main, through Obtainium, on the same day.

Not verified: the apps on a real phone; a real model; a real mailbox; the owner's own store and disk, and so how long the
copy at the first start takes there.

What it brings:
- **An automation can start when a collection changes.** «Cuando cambia una colección» hears a row made, modified (any field,
  or only those chosen) or deleted, among «Solo estas filas», and gives it with what it held before. A notice for each
  expense over 100 €, or a repeated task that makes the next one when it is marked done.
- **An automation can start when a file is uploaded.** «Al subir un archivo», in a collection and for a kind of file if
  wanted. What is read of a file counts as from outside.
- **Once per row, and never in a circle.** The changes of a row are joined until it has been still for some seconds. Nothing
  starts by its own writes, by «Deshacer», by an import or by what comes from outside by itself; three automations in a
  chain at most, ten starts a minute, and past a hundred rows waiting one line of «Ejecuciones» says how many were left out.
  A server that restarts neither loses a start nor repeats it.
- «Publicar» says which automations its writes can start, the Mapa draws it, and a run has «Ver la fila».
- **The assistant can run your automations when you ask.** Mark «El asistente» in «La pueden iniciar» of one, publish it,
  and tell Boni in the conversation «ejecuta el cierre de noviembre». A card says which one it is and what each of its
  fields will hold («Sin valor» when none), and it runs only after your «Sí». Its answer, and what it asks, come in that
  same turn; what it proposes waits in the Bandeja. «Deshacer» in the turn takes back what the automation did too. One
  automation a message, as the last thing of what you ask.
- **Your yes on the card starts it, and nothing more.** Each of its steps keeps its own «Permiso», nothing from a mail or
  a page can start one, and a page's chat runs none.
- Asked for one that is off, not published, already running or not open to it, Boni says so and what to do.
- «Ejecuciones» says «La ejecutó el asistente», and the Mapa draws it. The assistants connected by the MCP see what can
  start each automation and what in your pages uses it.
- A turn of the conversation that ends with nothing to show says «Hecho.» instead of staying empty.
- **The card of an automation Boni runs for you says what it really uses.** A date with an hour is read in your time zone
  and shown as a day and an hour, never as a long number, and a box as «Sí» or «No». «Llamar automatización» reads such
  a date the same way.
- **Your «Sí» is for the version you saw.** If another one is published meanwhile, Boni shows a new card instead of
  running it. If it was already waiting behind other automations, it does not start, and Boni says why.
- **If the connection is cut as you say «Sí»**, Boni says how it went. It used to say that it could not be done, though it
  had been, and to offer to try again. A card that no longer waits (answered, too old, or from before a restart) now
  says so in words, and to look whether it was done before asking again.
- An automation that starts when your data changes goes on starting if the server's clock is put back.
- **«Funciones».** Code with a name, its inputs and its tests, written once in the «⋯» of «Automatizaciones» (or of an
  automation's editor) and called from a «Código», an expression or an «Agente»'s code as `$fn('iva', { importe: 100 })`.
  «Probar» runs its tests in the box without saving anything. An «Agente» can also have one as a code tool («Añadir de
  «Funciones»»).
  - A function calculates and reads, with the connections of the step that calls it. It does not save, and it does not
    call another function.
  - Changing one changes nothing that already runs: each published version carries its own copy. The screen says which
    automations go on with the earlier one, and publishing them again brings it up to date.
- **Templates in «Nueva».** The empty canvas offers five, under the triggers: a daily notice about some rows, a summary of
  the week, sorting rows with AI, asking before saving, and a notice when an automation fails. Choosing one copies its
  steps to a draft; it names none of the collections, and marks what is left to choose.
- Still to come of this phase: packages with automations, «Pedir a Boni» and «Escribir con IA».
- **What two change at once is joined field by field, and yours always stays** (task 262, third part of «Datos»). Change a
  task's title while an automation changes its date: both stay.
  - If both change the same field, yours stays, whoever came first, and the other waits in the Bandeja as «Dos valores a la
    vez», with «Poner lo suyo» and «Dejar lo mío». Until now the last one won, or the automation failed.
  - In a note's text, two changes in different places both go in.
  - In the calendar, an event's title changed in one window and its hour in another: both stay. The same thing changed in
    both still asks.
  - An assistant connected to Boni is told what was not written over yours, and can ask only for what changed since the last time.
- **«Deshacer lo que hizo…», in Auditoría**: choose since when and who (an assistant, an automation, yourself), and Boni says
  how many changes it takes back and which stay because someone changed them after. It can be taken back too.
- **What two change at once was tried until it broke, before you get it** (task 264): thousands of invented lives of a
  calendar in three windows, assistants and automations at the same time, answers lost, servers killed, and the apps and
  servers of releases 60 and 64. What it found is put right:
  - In the calendar, an event changed twice in a row on a slow connection no longer takes back in silence what an
    assistant or another device had changed in it meanwhile.
  - Going back on your own change is no longer ignored after the server starts again, nor when something else had written
    the same; and changing an event's hour no longer takes back the title an assistant gave it later.
  - «Deshacer lo que hizo…» leaves a column or a collection the assistant made if you put something in it, and says so. It
    also says when some of its words stay inside a text you went on writing.
  - A card of «Dos valores a la vez» that would empty a field says it in the apps of before too.
- Boni goes on answering while it makes the daily copy, an export or «Comprobar registro», and while an assistant or the
  app reads a whole collection: another thread of the server reads them. With an invented store of your size, whoever
  asked for something meanwhile waited up to 6 seconds, and now about a hundredth of one; on a NAS those seconds were
  minutes. The copy and the export themselves take as long as before, and nothing changes on the screen.
- A run that waits has «Cancelar la espera» in «Ejecuciones» also when it had saved something: it stops there and what it
  saved stays, with «Deshacer lo que hizo» beside it. Until now only undoing everything stopped it.
- A page that a called automation opens is opened, or offered, when the one you started ends. It was opened by nobody.
- The «Tiempo» limit of an automation that calls another no longer counts what the other one takes; the two together stop
  at 10 minutes.
- «Llamar automatización» inside «Por tandas» fails before calling when the other one has come to wait for something. It
  was called first, and what it did stayed.
- «Reintentar» pressed again because its answer was lost gives the run it had started, not a second one.
- A page shown as the device kept it, while the server is reached, starts its «Al abrir» even when that was set on another
  device since.
- «Duplicar» of «Aviso del presupuesto» gives a copy whose text finds its figures, asked for by name when it is run.
- «Comprobar registro» may take up to 3 minutes, as the server's measures; it was cut at 30 seconds.

## 2026-12-24 (sixty-fourth) — server 0.8.140 · Boni desktop 0.4.105 · Boni Calendar desktop 0.8.35 · Boni Android · Boni Calendar Android

What it brings is, above all, automations that call others, wait and hear failures; blocks of a page that take their data
from an automation; pages and collections in windows of their own; and a history that takes far less space.

Needs:
- In this order: the server, Boni's desktop app and Boni Calendar's, and both Android apps, all on the same day.
- **What releases 61, 62 and 63 ask for still holds**, and none of them needs to be installed first. «Al cambiar», «Al
  abrir», the blocks fed by an automation, the names given to tables and the new steps («Llamar automatización»,
  «Esperar», «Por tandas», «Falla una automatización») wait until the server and every app are updated, also those of a
  computer or a phone used little: an app or a server before release 62 shows such a page empty, and what is written in it
  there replaces the page.
- Coming from 0.8.136, one thing to look at before the server (from 0.8.137 it is done already), in the automations
  already published: a field set as «Fijo» and left blank under «Modificar» or «Crear o modificar», when the field is not
  a text. In 0.8.136 it fails and changes nothing; from 0.8.137 it **empties that field** in each row it modifies. If the
  blank was an oversight, write the value or take the field out, and publish, before updating.
- The server, 0.8.140. It replaces 0.8.139 or 0.8.136, or any from 0.8.133. From «Ajustes → Servidor», also on the phone,
  or by asking an assistant for it, with the owner's one-time code. No copy by hand, because the piece copies the databases
  with the server stopped.
- **The first start moves the history to its new form, by itself**, with free disk for twice the store; without it nothing
  is moved, the server works the same and tries again every hour. First it copies the whole store, and while it copies the
  apps get no answer: 6 seconds with an invented store of 1 GB on a fast disk, and some minutes on a slow one. Then it
  converts and compares while it answers. Until that ends, best not to restart it; if it is cut, it goes on where it was.
- **Seven days later, at night, the old form of the history is emptied** (decided 2026-12-24), after another copy of the
  store; the next restart after that makes the store smaller. Until then it takes up to half as much again.
- **Going back is possible until that night, and not after it.** In those seven days 0.8.139 and 0.8.136 open the store,
  write in it and undo, and this release takes in what they wrote; there only the server's measures answer with an error.
  Once emptied, an earlier server shows the rows without their history and cannot save anything: what is left is the copy
  made just before, kept 30 days, without what was written since.
- Before going back in those seven days, with this release still running: «Ninguna» in «Al cambiar» of each control and in
  «Al abrir» of each page (only for 0.8.136), «Una colección» in the blocks fed by an automation, no name in the tables,
  and turn off the automations with the new steps. What waits in the Bandeja goes on waiting in either one, but answer first
  what an automation called by another asks: the earlier server fails it, and the one that called it waits for ever.
- **After the update, mail lost in the last 30 days is read by itself**, coming from 0.8.138 or before: what no model could be
  asked about, or what a restart cut. Its cards arrive in the Bandeja at the next checks, within the day's limits.
- Some minutes after the update, «Ajustes → Servidor → Medidas», «Copias», says whether each copy would come back whole. A
  copy is of use only with its key: keep both `backups/` and `secret.key` somewhere that is not the server too.
- Boni desktop 0.4.105 and Boni Calendar desktop 0.8.35, after the server, with one button: «Actualizar», in Boni's
  «Ajustes → Escritorio». They replace 0.4.98 to 0.4.104 and 0.8.30 to 0.8.34. An AppImage goes on being replaced by hand.
- Boni Android 0.2.578 and Boni Calendar Android 0.1.205, from main, through Obtainium, on the same day.

Not verified: the apps on a real phone; a real model; a real mailbox; the owner's own store and disk, and so how long the
copy at the first start takes there.

What it brings:
- **An automation can call another.** Mark «Otras automatizaciones» in «La pueden iniciar» of one, publish it, and add
  «Llamar automatización» to the other: it fills the fields the first asks for and goes on with the rows that reach its
  «Devolver». Each does its own with its own «Permiso», three deep at most and never in a circle, and undoing the caller
  undoes all of it. The one called lists who calls it, and «Ejecuciones» goes from one run to the other.
- **An automation can wait.** «Esperar» stops a run for a time or until an hour, 30 days at most, and it goes on where it
  was even if the server was restarted.
- **An automation can start when another fails.** «Falla una automatización», for all of them or a list, gives which one
  failed, in which step and why. A failure never makes a chain.
- **«Por tandas»** runs the steps after it once per group of rows, one group after another.
- Still to come of this phase: starting on a change in a collection and on an uploaded file, and the assistant running
  the ones that let it.
- **What was left of pages with automations** (task 87, third part of phase F17). To try it, in a page with a «Mes» control:
  - A chart, a figure or a table can take its data from an automation that only reads: in its panel, «Una automatización».
    It is up to date as the page opens, as the control changes and as the data does, with nothing to press.
  - In any table, a row's menu has «Ejecutar automatización…»: the ones that ask for a row of that collection («Campos que
    pide», «Fila de una colección»), started with it, and «Nueva automatización», which makes one that already reads it. On
    the phone, holding the record down.
  - In the editor, «Actuar en una página» has «Abrir página»: at the end of the run the page opens in front of you. If you
    went elsewhere or are writing, a notice offers it instead.
  - The name of a chart, a figure, a button or a control is at the head of its panel, and a table can have one of its own.
  - «Mapa», with «Con páginas», draws what in a page starts an automation, what feeds a block and what each does in which block.
- An automation that begins to write, to use the AI or to tell something stops feeding blocks, and the block says so.
- Left out: all the page's values at once (`$page`). «Leer valores» and the fields an automation asks for already give them.
- Left for the next phase: that the assistant and Claude see the same list of what in a page can start or be acted on.
- **A page or a collection in a window of its own** (Boni desktop, task 170): «Abrir en una ventana», in the top bar and in
  the sidebar's menu of each page and collection. Several at once, on any screen; asking for one that is open brings its
  window up, and «Abrir en Boni» takes it back to the main one. The conversation, the Bandeja and Ajustes stay in the
  main window and come up there when they are asked for.
  - What is typed in each window is kept apart until the server has it: the same note written in two of them without a
    connection keeps both texts, also with one closed or Boni quit at once.
- **Boni Calendar's preview of a note is always Boni Calendar's**: with no address of Boni in its settings it opened Boni's
  window; now it loads from the calendar's own server. It asks once for user and password, goes away with the
  calendar, and says so when it cannot be loaded.
- The history of your records takes far less space: each change keeps only the fields that changed, and a long text only
  the words that did. With an invented store of your size, 25,000 changes go from 238 to 18 MB. A row's history,
  «Recuperar» and Undo do the same as before, with the changes made before this too, and nothing in the apps changes.
  The one difference: a row's history no longer names a field that was written with what it already had.
- The server moves it by itself while it answers: a sealed copy first, then the conversion with each change compared
  with what it said, seven days with both forms, another copy and, at night, the old form emptied; the next restart
  packs the file. If anything does not agree it stops with nothing lost, and says so in its log, in
  `diagnose` and in `server_measures`.
- The history's move to its new form was tried against the servers of releases 55, 60 and 63 with invented stores: random
  lives, 25,000 changes in a real server killed 46 times on the way, a full disk, a clock moved, and the way back to 63.
  Every past version, undo and export reads the same, but for a line with half an emoji, which now keeps its author. What
  it found is put right:
  - A record made with an empty text no longer stops the move for ever.
  - A change that is damaged, or says something the new form does not keep, stops the move and is said by its number,
    instead of failing every hour or being emptied. One altered by hand goes on being found after the emptying.
  - The seven days are time the server saw go by, and a clock that jumps ahead no longer empties the old form early nor
    removes the copies made before.
  - An earlier server that writes in the store while this one is open breaks nothing, and what it deletes for good goes
    from the new form too.
  - What a copy cut in two leaves in the backups' folder is removed at the next one, and a full disk says it is full.
- **The daily copies are opened as soon as they are made, the way a recovery would** (task 259). Nothing changes in the
  apps. Until now a copy cut half way by a restart or a full disk kept the day's name and was taken as good, without a word.
  - A copy that does not come back whole is made again, and if that one fails too a notice says so. No older copy is deleted
    until a new one has opened.
  - From nothing: the folder of copies and `secret.key` are enough to have the whole of Boni on an empty server. The steps
    are in `docs/servidor.md`, «Recuperar Boni desde sus copias», and were followed as written with copies of releases 55, 60 and 63.
  - «Ajustes → Servidor → Medidas» says how many copies there are and whether each would come back whole, and so does
    `server_measures` to an assistant.
  - A new command, `check-backups`, opens every copy the server keeps, with each of its files, and says which would not come back.
  - Recovering a copy no longer stops at the first damaged file: the rest comes back and what is missing is named.
- What an automation called from a page's chat would write now waits for your «Sí», as everything else that chat does; it
  was saved without asking.
- «Reintentos» on «Llamar automatización» no longer repeats what the other one had already saved, proposed, told or
  asked before it failed, nor calls again one you cancelled.
- While an automation that was called is still running, undoing or repeating the one that called it says «En ejecución»;
  it said it was undone and the rest was saved after.
- «Reintentar» on a run that waits cancels that one: both went on, and did the rest twice. One that another automation
  called and waits for is not repeated apart.
- A run that waits and has saved nothing has «Cancelar la espera» in «Ejecuciones».
- In «Por tandas», rows that reach a step from outside the groups, beside the group's own, go through once, not once per
  group.
- An automation you start from a page that waits, or calls another that waits, opens its page when it goes on, or offers
  it when it took more than ten minutes.
- An automation no longer stays waiting for one that was cancelled meanwhile, and «Esperar» until a day that does not
  exist fails and says so.
- **The money's charts say the right figure in the cases where they did not.** Renaming a column of the movements (the
  amount, the date, the category) no longer leaves every total at 0. Renaming a category takes the charts and the
  shortcuts that name it along. A category or a debt sent to the trash goes on being what it was, so its transfers do
  not turn into spending. The comparison with another period stays under its own month when a chart is ordered by value,
  covers «Todo» or crosses a 29 February,
  and a whole February is compared with the whole one of a leap year. «Resto» adds up in a chart split in parts. Movements in a collection inside the
  movements count. «Todo» goes back to the first movement. A movement in another currency is not added up as euros, and
  the chart says how many it leaves out.
- **A table in a page adds up, sorts and searches up to 5,000 rows, not the latest 2,000**, and while any is missing its
  sum says of how many it is. Ordering by a relation goes by the names it shows, and words with accents go in their place.
- **An export with a collection inside another can be imported again**, and a row that points to something deleted keeps
  the rest of what it points to.
- Telling Boni «pulsa Aceptar» is no longer a blind yes: for what an automation proposed, the card says which one it is,
  how many rows it changes in each collection and the first of them by their titles.
- When what you tell Boni to accept can no longer be accepted, it says so and why, instead of «Listo». A deletion you
  accept that way stays in the Bandeja, which asks for its own «Sí»; it was lost without deleting anything.
- The Bandeja's count goes down at once with what Boni accepts or rejects for you.
- A page made from one of Boni's templates is still one, with its «Restaurar», after its width changes.
- «Nueva automatización» from a page or from a row gets a real name; it was called «auto.new.name».
- Boni Calendar: «No se repite», or an earlier end, on a repeating event says how many events went, with «Deshacer»; they
  went without a word.
- An automation or a page's button pressed again because the connection was cut is the same run, not a second one that
  writes twice.
- An automation started from a table's row waits for what you have just written in that row; if it could not be saved, it
  does not start and says so.
- An automation that asks you something and then opens a page opens it, or offers it, once you answer.
- Telling Boni «pulsa Aceptar» shows what the proposal's card says of it («Pasado», «Hecho», «Ya está en el calendario»),
  and accepts nothing if that changed before your «Sí».
- What Boni points at no longer moves the page while you are writing in it.
- «Leer correo» tells you when more than 500 mails wait and the oldest are left unread; they stay saved, and
  «Proponer tarea» on a mail reads that one.
- «Mover a…» in a table row's menu takes the keyboard.
- «Traer correo», «Revisar instrucciones» and «Aviso del presupuesto»: opening a step shows only what you can change in it
  («Cada cuántas decisiones», «Cuántos casos repite», the notice's «Texto»), its cap when it has one, or «Nada que
  cambiar».
- «Duplicar» on one of Boni's automations says how many of its steps do not work in the copy, and each says why.
- The «Chat» block of a page has «Modificar…» in its handle: from there you open its automation, or change a chat that is
  not one yet. Before, that panel could only be reached right after adding the block.
- «Revisar instrucciones» learns from what you correct before accepting. It took a shortened title or another date of the
  same year as the same thing, so it saw nothing to improve.
- «Ejecuciones» keeps the last 100 of an automation whole even after going back to the format before and converting again.
- A long flow converted to an automation no longer stops at 200 steps, 1,000 rows or 20 calls to a model when it fitted
  before.

## 2026-12-24 (sixty-third) — server 0.8.139 · Boni desktop 0.4.104 · Boni Calendar desktop 0.8.34 · Boni Android · Boni Calendar Android

What it brings is, above all, «Leer correo» losing no mail or answer, Boni Calendar's repeated events keeping their later
events, and Boni lighting up what it changes and the buttons it names.

Needs:
- In this order: the server, Boni's desktop app and Boni Calendar's, and both Android apps, all on the same day.
- **What releases 61 and 62 ask for still holds**, and neither needs to be installed first. «Al cambiar» and «Al abrir»
  wait until the server and every app are updated, also those of a computer or a phone used little: an app or a server
  before release 62 shows a page set to start something by itself empty, and what is written in it there replaces the page.
- Coming from 0.8.136, one thing to look at before the server (from 0.8.137 it is done already), in the automations
  already published: a field set as «Fijo» and left blank under «Modificar» or «Crear o modificar», when the field is not
  a text. In 0.8.136 it fails and changes nothing; from 0.8.137 it **empties that field** in each row it modifies. If the
  blank was an oversight, write the value or take the field out, and publish, before updating.
- The server, 0.8.139. It replaces 0.8.138 or 0.8.136, or any from 0.8.133. From «Ajustes → Servidor», also on the phone,
  or by asking an assistant for it, with the owner's one-time code. No store migration of its own; over 0.8.136 it makes
  release 61's, by itself at the start and in an instant. No copy by hand, because the piece copies the databases with the
  server stopped.
- **After the update, mail lost in the last 30 days is read by itself**: what no model could be asked about, or what a
  restart cut. Its cards arrive in the Bandeja at the next checks of the mailbox, within the day's limits. A mail being
  read just as the server restarts is read again by the new one, up to three times.
- Boni desktop 0.4.104 and Boni Calendar desktop 0.8.34, after the server, with one button: «Actualizar», in Boni's
  «Ajustes → Escritorio». They replace 0.4.98 to 0.4.103 and 0.8.30 to 0.8.33. An AppImage goes on being replaced by hand.
- Boni Android 0.2.569 and Boni Calendar Android 0.1.201, from main, through Obtainium, on the same day.
- Going back: 0.8.138 opens the data this release leaves as it is. For 0.8.136, first choose «Ninguna», with this release
  still running, in «Al cambiar» of each control and in «Al abrir» of each page that has them; without it the page shows
  empty there. Either one loses again a mail being read as it stops, or read with no model to ask: look first that «Leer
  correo» is not running. Checked in both directions on an invented account of 7,700 entries, 40,000 operations and 45,000
  actions, and on one with an invented mailbox.

Not verified: the apps on a real phone; a real model; a real mailbox; the owner's own store and disk.

What it brings:
- «Leer correo» no longer loses a mail or an answer:
  - with no model to ask (the provider down, a key refused, no credit or budget), mail waits and is read by itself once
    one answers; one a restart cut is read again too;
  - what you answer in the Bandeja is proposed also when a model fails to fill its fields, when the collection was
    renamed meanwhile, or when the server restarts right then;
  - a sender with a lot of mail in a day no longer keeps everyone else's from being read;
  - the same mail is not brought twice after the mailbox changes its numbering or the server stops halfway.
- «Volver a leer» and «Otra vez» take back the question that was waiting, instead of asking it twice, and an older mail
  of a thread answered later no longer replaces what a newer one proposed.
- A collection closed to the models is never named to the one that decides where a mail goes: you are asked instead.
- «Proponer tarea» says «Una pregunta en la Bandeja» when it has a doubt; it said there were no tasks.
- What an answer in the Bandeja sets going shows in a few seconds, not up to a minute later, and a question already
  answered on another device says it is closed, not that it expired.
- When more than ten notices come within an hour, the phone says afterwards how many it did not show.
- Boni Calendar, «Repetir» in an event's detail: picking the repetition it already has, or «Personalizado…» in one with
  its own (one that ends some day, say), no longer takes the repetition away with the events after it.
- A repeated event changed or deleted without a connection for some days: the events the server had added
  to it meanwhile change or go with the rest. Before, one stayed and the series came back from it.
- A repeated event whose repetition was changed midway, or moved with «Este y los siguientes», goes on on its new days a
  year from now, with none missing, repeated or on the old days; one deleted alone just before deleting the ones after
  it does not come back. What an earlier version already put on a wrong day is not touched.
- Changing only when a repetition ends keeps its later events, with what was written in each. Before, they were made
  again, empty.
- Several events of one series dragged together with «Todos los eventos» move once; an event of the night the clocks
  change, moved with its series, leaves the others their length.
- Calendars from other services: a repetition Boni cannot follow whole («el último viernes», «los días 1 y 15») shows
  once and is counted in Settings, not on days that are not its own; one that ends says its real last day.
- «Hoy» and the phone's reminders tell an event linked to another service's calendar at the time it has there now, and
  once; the inbox's cards count the last day of an outside event of several days. A copy of a linked event is not linked.
- **What Boni changes lights up by itself.** When Boni writes something for you, the row, the block of a page or the new
  collection it changed is outlined for a moment where you already see it, without you asking and without opening
  anything. The page moves only when none of it is in view and you are not writing in it.
- **Ask Boni what you can do here.** «¿Qué puedo hacer aquí?» names the buttons on your screen and outlines them;
  «pulsa Nuevo» outlines that button and prepares what it does, asking for what is missing. What needs your «Sí», such
  as deleting, still waits for it.

## 2026-12-24 (sixty-second) — server 0.8.138 · Boni desktop 0.4.103 · Boni Android

What it brings is, above all, pages that start automations by themselves, when a control changes or as the page opens;
«Parar» stopping a turn that goes on after a card; and faults fixed in the pages of the release before and in the
assistant's turns.

Needs:
- In this order: the server, Boni's desktop app, Boni's Android app, all on the same day. Boni Calendar does not change
  (its desktop 0.8.33 and its Android 0.1.199 stay as they are).
- **«Al cambiar» and «Al abrir» wait until the server and every app are updated**, also those of a computer or a phone
  used little. An app or a server from before does not understand a page set to start something by itself: it shows the
  page empty, and what is written in it there replaces the page. With the server before, the new apps offer neither.
- Coming from 0.8.136, one thing to look at before the server, as release 61 said (from 0.8.137 it is done already), in
  the automations already published: a field set as «Fijo» and left blank under «Modificar» or «Crear o modificar», when
  the field is not a text. In 0.8.136 it fails and changes nothing; from 0.8.137 it **empties that field** in each row it
  modifies. If the blank was an oversight, write the value or take the field out, and publish, before updating.
- The server, 0.8.138. It replaces 0.8.137 or 0.8.136, or any from 0.8.133, with nothing to install in between: release
  61 need not be installed first. From «Ajustes → Servidor», also on the phone, or by asking an assistant for it, with the
  owner's one-time code. No store migration of its own; over 0.8.136 it makes release 61's, one more table and one more
  column, by itself at the start and in an instant. No copy by hand, because the piece copies the databases with the
  server stopped.
- Boni desktop 0.4.103, after the server, with one button: «Actualizar», in Boni's «Ajustes → Escritorio». It replaces
  0.4.98 to 0.4.102. An AppImage goes on being replaced by hand.
- Boni Android 0.2.567, from main, through Obtainium, on the same day as the desktop.
- **Going back needs one thing first**, with this release still running: «Ninguna» in «Al cambiar» of each control and in
  «Al abrir» of each page that has them. Without it the page shows empty in the version before; nothing is lost while nobody
  writes in it, and it is whole again when this one is back. With that done, 0.8.137 and 0.8.136 open the data this
  release leaves as it is (checked in both directions on an invented account of 7,700 entries, 40,000 operations and 45,000
  actions). An automation with «Leer valores» or «Poner valor» does not run in them; with 0.8.136, nor does one that a
  page's button starts or that shows in a block.

Not verified: the app on a real phone; a real model; the owner's own store and disk.

What it brings:
- **Pages that start automations by themselves** (task 87, second part of phase F17). To try it, in a page with a «Mes» control
  and a chart that an automation draws:
  - Open the control's panel and, in «Al cambiar», choose the automation. Change the month: the chart is drawn again, with
    no button. Several changes in a row start it once, with the last value.
  - In the page's «⋯», «Al abrir» does the same each time the page is opened.
  - In the editor, «Actuar en una página» has two more steps: «Leer valores» gives what the controls of a page hold, and «Poner
    valor» changes one of them.
- One that changes data, uses the AI, or tells or asks something does not start by itself until «Iniciarla sin que yo pulse
  nada» is ticked for it, in that control or page. The copy of a page or of a control is born without it. A control changed by an
  automation, by Boni or by Undo starts nothing.
- «Disparado por el usuario» lists the buttons, controls and pages that start it, and a run opened from «Ejecuciones» says
  what it showed in a page and what it put in a control.
- «Deshacer lo que hizo» does not put a control back: it is changed by hand.
- Left for later: opening a page from an automation, all the page's values at once (`$page`), blocks that take their data from an
  automation, starting one from a table's row, naming any block by hand, the pages in the map and the one list of what can
  start or be acted on.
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
- **«Parar» stops a turn that goes on after a card.** Once a card was answered, or a «Sí» given, the turn went on and
  «Parar» did nothing.
- **«Guardar» on a rehearsal that classifies or summarises a list and also creates or deletes rows of it** no longer
  stops halfway: each row keeps what the rehearsal showed, and only the new ones are read.
- **Automations: small faults** (task 251):
  - When the text an AI step gives has a link or HTML, which is not let through, the model is told once and may write it
    again; if it does it again, the step says that was the reason.
  - A value such as `{{ $('Paso').first().json.campo }}` gave nothing without a word: now the editor warns that the step
    gives no field `json`.
  - The «Conexiones» table of an «Agente» or a «Código» shows all its columns beside «Entrada» and «Salida»: each
    collection takes two lines where it does not fit.
- A quote in a note whose text starts with «[!note]» stays a quote when the note is opened again.

## 2026-12-24 (sixty-first) — server 0.8.137 · Boni desktop 0.4.102 · Boni Android

What it brings is, above all, pages and automations connected: a button of a page starts an automation with what the
page's controls hold, and its result shows in a block of that page. Then, faults fixed in what an automation writes,
and every turn of the assistant on the new engine.

Needs:
- **Before the server, one thing to look at**, in the automations already published: a field set as «Fijo» and left blank
  under «Modificar» or «Crear o modificar» (or in what an «Agente» may modify), when the field is not a text: a number,
  a day, an amount, a box, an option. Until now it failed, or could not be accepted, and changed nothing. From this release it does what it
  says and **empties that field** in each row it modifies, the first time it runs, by itself if it has a schedule. The
  same for an «Expresión» that comes to an empty text. If the blank was an oversight, write the value or take the field
  out, and publish, before updating. After it, «Modificar» says so in the step: «Deja «Día» vacío».
- In this order: the server, Boni's desktop app, Boni's Android app, all on the same day. Boni Calendar does not change
  (its desktop 0.8.33 and its Android 0.1.199 stay as they are). With the server before, the new apps offer nothing of
  the pages' part and go on as they did; the old apps work with this server.
- The server, 0.8.137, after that. It replaces 0.8.136, or any from 0.8.133, with nothing to install in between. From
  «Ajustes → Servidor», also on the phone, or by asking an assistant for it, with the owner's one-time code. It brings a
  store migration, one more table and one more column, by itself at the start and in an instant; no copy by hand,
  because the piece copies the databases with the server stopped.
- Boni desktop 0.4.102, after the server, with one button: «Actualizar», in Boni's «Ajustes → Escritorio». It replaces
  0.4.98 to 0.4.101. An AppImage goes on being replaced by hand.
- Boni Android 0.2.564, from main, through Obtainium, on the same day as the desktop.
- Going back: the server 0.8.136 opens the data this release leaves, with nothing to put back (checked in both
  directions on an invented account of 7,700 entries, 40,000 operations and 45,000 actions). While it runs, a button
  that starts an automation answers that it cannot, an automation that shows in a block does not run, «Medidas» in
  «Ajustes → Servidor» gives an error, and a blank «Fijo» fails again without writing. The pages,
  their buttons, the automations and their results are still there when this one is back.

Not verified: the app on a real phone; a real model; the owner's own store and disk.

What it brings:
- **Pages and automations** (task 87, first part of phase F17). In a page, a button starts an automation with the values
  of the page's controls, and what it computes shows in a block of the page. To try it:
  - In a page with a «Mes» and a «Categoría» control, add a button, open its panel and choose «Hace: Automatización» and
    «Nueva automatización». It opens in the editor with a field for each control.
  - Add «Contar o sumar», with «Mes» and «Categoría» in its conditions, and then «Mostrar en un bloque» (in
    «Actuar en una página») with a chart of the page. Publish it and press the button: the chart shows the result.
  - Another button with an «Agente» and «Mostrar en un bloque» over a text shows its answer under that text.
- A result says which automation gave it and when, and «Con otros valores» when the controls the
  button passes have changed since. «×»
  puts it away and the block shows its own data again. The page itself is not changed.
- «Disparado por el usuario» says who else may start it («La pueden iniciar»: «Páginas»; nobody else until it is ticked)
  and which buttons do. The button's panel says on which blocks it acts, and the page outlines them.
- «Contar o sumar» over an amount of money or a date gave no value to the next steps. Now it does.
- Left for later: reading and setting a page's values from an automation, opening a page, starting one when a control
  changes or a page opens, all the page's values at once (`$page`), blocks that take their data from an automation,
  starting one from a table's row, naming any block by hand, the pages in the map, the one list of what can start or be
  acted on, and saying which automations start another (phase F18).
- **Automations: faults found by using the AI steps** (task 249):
  - An «Agente» with every field «Fijo» or «Expresión» could never create or modify a row. Now it does.
  - A «Fijo» left blank in a day, a number or an option was proposed and could not be accepted: the card said that the
    data had changed. Now it leaves the field empty, and under «Modificar» the step says so («Deja «Día» vacío»).
    A proposal that waits from before is still not accepted: discard it.
  - A «Fijo» in a field of several options, of money or of a day and hour was never saved. Now it is; an amount is in
    euros.
  - An automation published with such a blank under «Modificar» failed; with this release it runs and empties the field.
  - «Crear o modificar» by an amount of money could modify another row that had an amount; now only the one with that
    amount in that currency. A table's filter «es» finds an amount too.
  - A value a field does not take is no longer proposed: the step fails and says the field and its collection. When a
    model gave it, it is told and may give another.
  - In the Bandeja, «Corregir» showed a proposed box as not ticked and its options empty, and the card said `true` or
    `["o_…"]`. Now each shows as it is.
  - With the Bandeja open beside a step, its controls were too narrow to read. Now each takes the column's width.
  - On the phone, the number on «Bandeja» left out the suggestions that Inicio counted.
- «Medidas» called «Ejecuciones» the plans of the assistant's turns: now «Planes de los turnos»; the automations' runs
  are in «Índices, búsqueda y ejecuciones».
- What an assistant adds at the end of a note whose last code block was never closed is no longer more of that code.
- **«Guardar» on a rehearsal of the assistant writes only what the rules let it, and never leaves the turn stuck.** Four
  older faults:
  - what a reader (a summary, a classification) said in the rehearsal, when after «Guardar» something from outside decides
    it or reaches it, now goes to the Bandeja; it was written with no question;
  - the same card answered from two devices at once, with the data changed since, no longer writes what was only being
    rehearsed: the second answer waits for the first;
  - a reader that depends on a row the plan makes now runs after «Guardar»; the turn stopped there;
  - if a row the rehearsal needs was deleted before «Guardar», the turn stops and says so with nothing done, and «Descartar»
    discards; it gave an error and the card stayed there for ever.
- **The assistant's turns run on the new engine.** Turns that kept the old engine (an answer that
  names the row just created, a list without a title, a count, a condition on the second row found, a list a search
  gave, a question by a property or with computed options) now run on the new one step by step, and give the same
  rows, proposals, cards and answers. Nothing in the apps changes. «Parar» also stops, before its next step, a turn
  that calls no model.
- `server_measures` and `diagnose` say how many turns run step by step, and why.
- **A rehearsal runs on the new engine too, so no turn of the assistant uses the old one.** What it shows, its card and
  what «Guardar» does are the same as before. A reader (a summary, a classification) inside a rehearsal is not asked
  again when «Guardar» checks the card, so the card no longer comes back only because the model answered with other
  words. A rehearsal now has the ten minutes of work of any turn on the new engine.
- **An answer that says a date shows it as a date again** («24 dic 2026», not «2026-12-24»), and one that says something
  come from outside marks it again. Since most turns moved to the new engine, some of those answers reached the app as
  one text already written.
- A turn the new engine refuses stops with `engine-invalid` and nothing done, where it used to go on in the old one. The
  old engine is still there: `BONI_TURN_ENGINE=before` goes back to it.
- What the old engine leaves after each plan of the comparison is kept in the repository, so the comparison outlives it.

## 2026-12-24 (sixtieth) — server 0.8.136 · Boni desktop 0.4.101 · Boni Calendar desktop 0.8.33 · Boni Android · Boni Calendar Android

What it brings is, above all, notes and the calendar keeping what is written in two places at once or without a
connection, an «Agente» of an automation that can write what its permissions say, and the server's own measures in
«Ajustes → Servidor». Whoever comes from the server 0.8.133 gets the fifty-eighth and the fifty-ninth releases with
it, whose entries are just below.

Needs:
- In this order: the server, the two desktop apps, the two Android apps, all on the same day. No app needs the new
  server to go on working: with 0.8.133 or 0.8.135 the new ones only do not show what it brings (a step with
  JavaScript in a fixed value fails when it runs, without saving), and the old ones work with this server.
- The server, 0.8.136, first; it replaces 0.8.133, 0.8.134 or 0.8.135, with nothing to install in between. From
  «Ajustes → Servidor», also on the phone, or by asking an assistant for it, with the owner's one-time code. No store
  migration and no copy by hand: the piece copies the databases with the server stopped. It leaves one small file more
  beside them, `slow-days.json`, what was slow each day.
- Boni desktop 0.4.101 and Boni Calendar desktop 0.8.33, after the server, with one button: «Actualizar», in Boni's
  «Ajustes → Escritorio». They replace 0.4.98 to 0.4.100, and 0.8.30 to 0.8.32. An AppImage goes on being replaced by
  hand.
- Boni Android 0.2.562 and Boni Calendar Android 0.1.199, from main, through Obtainium, on the same day as the
  desktop. An app of before shows a toggle that the new one wrote as a list line that begins with ▸, and may show a
  backslash in a note's line that starts like a list or a heading without being one.
- Going back: the servers 0.8.133 and 0.8.135 open the data this release leaves, with nothing to put back (checked in
  both directions from each, on an invented account of 7,700 entries, 40,000 operations and 45,000 actions). While an
  older one runs, its faults are back too: of two windows that write one note the last one wins, and a step of an
  «Agente» with JavaScript in a fixed value fails without saving. With 0.8.133, also the repeated events copied
  without end, what is closed to the models read in four places, and «Comprobar registro» says broken after something
  is deleted for good, without anything being lost.

For him to look at, because it is about his data:
- **An «Agente» made before in the editor** says «ningún campo» in its permissions: it never could write any. Open its
  limits and choose «Decidido por un modelo» in the fields it may write.
- **Repeated events that end on another day** (past midnight, or of several days), in a calendar that keeps each
  repetition as an event of its own: the releases until the fifty-eighth could copy the last one without end. To know
  whether there are any, open that calendar about a year ahead, on the last day of the repetition; several identical
  events there are the copies, his to delete. Nothing deletes them by itself.
- **A chart filtered by «Proyecto o evento»** and saved before the fifty-ninth: from this release it follows the
  project by itself when it is renamed, without being opened and saved. One whose project was renamed before still
  says 0 €: choose the project again in its filter.

Not verified: the apps on a real phone; a real model; the owner's own store and disk.

What it brings:
- **A note open in two places keeps both texts.** Written in two windows or devices at once, or while the assistant
  writes in it, its two texts are joined and Boni says «Texto combinado con otros cambios»; until now the last one to
  save won, without a word. A paragraph changed in both stays twice.
- **What comes back as it was written:** a toggle and a callout are still that when the note is opened again, cut or
  copied, and a line that begins with «- », «# » or «> » is still a line. An app from before shows a toggle as a list
  line that begins with ▸.
- **Pasting:** what is copied from other editors built like Boni's keeps its format; taking back a paste over several
  lines is one step; a quote inside a list is not split; the hidden cells of a sheet stay out, and a button's words come.
- **Charts with negative values** draw their bars, down or to the left of zero; one with only refunds drew none.
- **The calendar:** «every 2 weeks» and «every month» fall on the right days when the series was made in another time
  zone, an event moved to the hour October repeats stays there, and the phone's week says on which day an event of
  several days ends. Without its only date column a calendar says so, not «Sin conexión». Two tabs of one browser no
  longer write over each other, nor does what waited while the server was updated.
- **Lists and names:** «Buscar» of a table starts empty in the next collection; a row deleted for good is «Borrado para
  siempre» where it is named, not «Sin título»; a very long title is in the tree; «Hoy» says how many it leaves out.
- **Automations and charts:** undoing a run after its column changed type leaves a value that fits, or none; a chart
  saved long ago with «Proyecto o evento» follows the project when it is renamed.
- **Notes, found by using them:**
  - Enter in the middle of a toggle's words keeps the ones after the caret, inside it; they were deleted.
  - A list item with a second line (Shift+Enter) keeps it when the note is opened again, and the numbers after it go on.
  - With a weak connection, a paragraph you go on writing is no longer left twice when another device wrote in the note
    meanwhile, and one brought back with Undo is no longer lost.
  - Two new lines that are alike, written in two windows, stay each in its place; one took the other's.
  - What another device puts back as it was before is no longer written over without a word, and what you have just typed
    does not leave the screen when the window comes back to the front.
  - What you typed while the note was in the trash goes by itself once another device restores it.
- **Several tabs without a connection:** what was changed in each one of Boni Calendar's, or typed in each one of
  Boni's in a browser, is saved once the connection is back, however they were closed. Until now two tabs closed without
  a connection could lose what waited in one of them, without a word. The same event changed in two tabs keeps the first
  change that arrives, and the calendar says that the other one was not saved.
- A capture made in one tab or window of Boni while another one was sending what waited is no longer lost.
- **Automations: the rest of the AI steps** (task 129):
  - An «Agente» made in the editor could not write any field, although its permissions said «Decidido por un modelo»:
    the engine refused every value. A permission taken out of «No» now starts with every field of the collection, and
    says how many («5 campos · hasta 20»). An «Agente» made before says «ningún campo»: open its limits and choose
    «Decidido por un modelo» in the fields it may write.
  - Under «Crear» and «Modificar», a field may be an «Expresión», with its value at the tested row under it, and one
    the model decides has a line, «Para qué es», that the model reads.
  - «Las hace este código» and «Herramientas de código» (in «Añadir opción») of an «Agente» are written in the editor
    of a «Código»: errors underlined, names completed, and the button that connects a collection.
  - «Extraer datos», «Clasificar», «Resumir» and «Escribir texto» can be added, under «Usar IA». The options of a field
    of «Respuesta» are a list; before, what was typed there was always refused.
  - A «Sugerencia» asks in plain words: «Has aceptado 19 de 20 propuestas de «Analista» en Tareas. ¿Quieres que guarde
    sin preguntar?». A run's proposal, and «Permiso» of a «Colección», say how many of its last ones were accepted.
  - A run shows the whole answer of its «Responder», not only its first 200 characters.
  - «Llega un correo» no longer says «500 en cola» in an automation that is not Boni's.
  - A list of fields stops offering «Añadir» at its most (12); a read a connection does not allow says «su conexión no
    lo deja».
  - Still missing: the time a real model takes per batch of texts, which is measured by hand, and a test that paints
    the phone's notice of a question.
- **How your server is doing, without commands:** Ajustes → Servidor has «Medidas»: what was slow in the last 14 days and what
  kept the server from answering, what takes the space, and how many of the conversation's turns still run on the old
  engine. Or ask Claude how the server is doing: it reads the same, without what you keep closed to the models. Measuring
  does not stop the server, and what was slow is kept across restarts, from the day this version is installed.

## 2026-12-24 (fifty-ninth) — server 0.8.135 · Boni desktop 0.4.100 · Boni Calendar desktop 0.8.32 · Boni Android · Boni Calendar Android

What it brings is, above all, repairs: faults of the last two releases that lost data or misled, found by using them,
and what you keep from the models now kept in four more places. It also gives what Boni remembers of you a screen of
its own, «Memoria». Whoever comes from the server 0.8.133 gets the fifty-eighth release with it, whose entry is just
below.

Needs:
- In this order: the server, the two desktop apps, the two Android apps, all on the same day. No app needs the new
  server to go on working: with 0.8.133 or 0.8.134 the new ones only do not show what it brings, and the old ones work
  with this server.
- The server, 0.8.135, first; it replaces 0.8.133 or 0.8.134, with nothing to install in between. From «Ajustes →
  Servidor», also on the phone, or by asking an assistant for it, with the owner's one-time code. No store migration
  and no copy by hand: the piece copies the databases with the server stopped.
- Boni desktop 0.4.100 and Boni Calendar desktop 0.8.32, after the server, with one button: «Actualizar», in Boni's
  «Ajustes → Escritorio». They replace 0.4.98 or 0.4.99, and 0.8.30 or 0.8.31. An AppImage goes on being replaced by
  hand.
- Boni Android 0.2.551 and Boni Calendar Android 0.1.193, from main, through Obtainium, on the same day as the
  desktop. An app of before shows a backslash in a note's line that the new one wrote and that starts with a number
  and a dot («1936\. Empieza»).
- Going back: the server's 0.8.133 and 0.8.134 open the data this release leaves, with nothing to put back (checked in
  both directions from each, on an invented account of 7,700 entries, 40,000 operations and 45,000 actions). While an
  older one runs, its faults are back too: the repeated events copied without end, and what is closed to the models
  read in the four places. With 0.8.133, «Comprobar registro» also says broken after something is deleted for good,
  without anything being lost.

For him to look at, because it is about his data:
- **Repeated events that end on another day** (past midnight, or of several days), in a calendar that keeps each
  repetition as an event of its own. The releases before could copy the last one without end. This one makes no more,
  and deletes none of those there are. To know whether there are any: open that calendar about a year ahead, on the
  last day of the repetition; several identical events there are the copies, his to delete.
- **A chart filtered by «Proyecto o evento»** and saved before goes on by the project's name, and counts 0 € if the
  project is renamed, until it is opened and saved once more. One filtered by «Con quién» always said 0 €; now it
  counts that person's expenses.

Not verified: the apps on a real phone; a real model with the closed collections; the owner's own store and disk.

What it brings:
- Boni Calendar: a repeated event that ends on another day (past midnight, or of several days) no longer makes copies of
  its last day without end. The copies already made stay: open that calendar about a year ahead, on the last day of the
  repetition; several identical events there are the copies, yours to delete. The last days of a series that you delete
  or move earlier no longer come back, and «This and following events» moved to another calendar are no longer doubled.
- A change that waited without a connection in one browser no longer writes over what another one, or Boni, changed
  meanwhile: it says there was a conflict. An event of whole days in a calendar kept in «Fecha y hora» stays in it, from
  0:00 to 0:00. Several events of one series dragged together move once. The calendar no longer stays «Sin conexión»
  once its date column is back.
- What you typed in a page or row that was deleted for good elsewhere is no longer trapped: save it as a new page or copy
  it, and the cross asks twice. Restoring from the Trash also saves what you typed meanwhile. A relation that names
  something deleted can be changed again. Ctrl+Z no longer gets stuck on something deleted for good.
- An expense refused when the network returns says so, still counts as not sent, and can be corrected, tried again or
  discarded with Undo. In «Apuntar gasto», Enter on a name that matches nothing no longer saves the expense without it,
  and what you have just made elsewhere is in its lists.
- Rows of a deleted collection stay in the Trash, and restoring one brings its collection back.
- What you paste keeps all its words: numbers and labels from Word, a year at the start of a line, emoji drawn as
  pictures. Pasting over everything selected replaces all of it, in a table's cell it stays in the cell, and at the end
  of a closed toggle it leaves what is inside where it was. A heading such as «C#» keeps its #, one bad link no longer
  takes the format of its line, and Ctrl+Z in a title undoes a paste of several lines.
- A chart filtered by «Con quién» counts that person's expenses (it always said 0 €), and one filtered by «Proyecto o
  evento» follows the project when it is renamed. A chart saved before keeps the name until you save it once more.
- Automations: answering a second «Preguntar» while the run goes on with the first is no longer lost, nor is an answer
  given just before the server restarts. A run can be undone or cancelled though one of its rows was deleted for good.
- What you keep from the models («Opaca», «Restringida» or «Privada», in «Privacidad») stays kept in four places where it
  still got through:
  - An automation that searches a collection you closed no longer hands its rows to «Redactar» or another step that a
    model reads: the step stops and says which collection. An «Agente» works with them without seeing them, and steps
    without a model go on as before. The same for «Incluir relacionadas» and totals, for a collection you close while a
    run waits for your answer, and for the rows kept from a test or pinned (test again if one stops for that).
  - Closing a collection also closes what Boni had already told you from it: the conversation keeps it for you, and the
    model no longer gets it with your next message.
  - Something Boni remembered from a note you closed stays closed when that note is deleted for good.
  - Through the connection for other assistants, a note of an «Opaca» collection no longer shows its title
    in the notes that point to it.
- If you close the mails' collection to the models, «Leer correo» stops reading them and says why, and «Revisar
  instrucciones» learns nothing from them.
- What an automation copies from a closed collection into an open one stays closed there too, also if you open the first
  one later: write that value again by hand to open it.
- What Boni remembers of you has a screen of its own, «Memoria», over the conversation beside «Registro» (on the phone, at
  the foot of its list) and in «Buscar»:
  - It is in two parts, «Sobre ti» (how you want Boni to be with you) and «Hechos» (what it knows of your life). All that
    was there is in «Hechos»; the «⋯» of each thing moves it to the other part, corrects it or takes it out, with
    «Deshacer».
  - Each thing says where it comes from, and opens the conversation it was said in.
  - What a model had saved before Boni asked waits on top for your «Sí»: it was not being used, and nothing was deleted.
- «¿Lo recuerdo?» lets you pick the part, «Hechos» unless you say otherwise.
- Tables, pages and lists (task 242). A table with columns left on the right shows it on that edge, and the frame of what
  has the keyboard's focus in it is no longer cut. An open row names its collection once. The title of a bar list or of
  a chart lists all its rows, with the keyboard and a finger too. On the phone a row has «Duplicar», held down and in
  «Más». A list with more options than it shows says so, and what is typed is looked for in all of them: the project of
  «Apuntar gasto», past the first 500.
- A mail that waits because 20 questions are without an answer is said as waiting, not as failed, in «Ejecuciones» and in
  its notice, and «Fallos» leaves it out. Boni reads it by itself once one is answered, as before.
- A mail server that answers drop by drop no longer keeps a check of the mailbox busy: an answer has two minutes and a
  connection ten.
- Needs the server for the last two; with the one of before, the apps say the waiting mail as they did.
- «Ajustes → Servidor» showed release 58 with no text of what it needs, because of how it was written. A release
  written so is now refused before it goes out.
- Nothing new to look for in the apps, but three faults less: a filter added to a chart from its bar and left with no
  value no longer makes the server refuse the chart, it is left out; what is typed in the form that runs a flow stops at
  the 2,000 characters the server takes; and an answer of no known shape to an automation's question no longer puts the
  question away as if it had been dismissed.

## 2026-12-24 (fifty-eighth) — server 0.8.134 · Boni desktop 0.4.99 · Boni Calendar desktop 0.8.31 · Boni Android · Boni Calendar Android

What it brings is, above all, that the trash can be emptied for good, that what is pasted keeps its format, that Boni
Calendar keeps each event's real moment in another time zone and shows a phone's week as a list of days, and that a
question of an automation is answered on the phone's notice. It also closes a privacy gap: what is remembered from a
collection closed to the models no longer reaches one.

Needs:
- In this order: the server, the two desktop apps, the two Android apps. No app needs the new server to go on working:
  with 0.8.133 the new ones only do not show what it brings, and the old ones work with this server.
- The server, 0.8.134, first; it replaces 0.8.133. From «Ajustes → Servidor», also on the phone, or by asking an
  assistant for it, with the owner's one-time code. No store migration and no copy by hand: the piece copies the
  databases with the server stopped.
- Boni desktop 0.4.99 and Boni Calendar desktop 0.8.31, after the server, with one button: «Actualizar», in Boni's
  «Ajustes → Escritorio». They replace 0.4.98 and 0.8.30. An AppImage goes on being replaced by hand.
- Boni Android 0.2.547 and Boni Calendar Android 0.1.191, from main, through Obtainium, last. Answering on the notice
  needs both this server and this Boni Android.
- Going back: the server's 0.8.133 opens the data this release leaves, with nothing to put back (checked in both
  directions on an invented account of 7,700 entries, 40,000 operations and 45,000 actions). What was deleted for good
  does not come back with it, and the rest of the trash can still be restored there. Its «Comprobar registro» says the
  log is broken from the first thing deleted for good, without anything being lost; with this release it is whole again.
  The privacy fix is lost while the older one runs.

For him to look at, because it changes his data for good:
- **«Borrar para siempre» and «Vaciar»** have no «Deshacer», and the only way back is a backup from before.

Not verified: the apps on a real phone, the notice's buttons and the lock screen among them; a real trip to another time
zone; pasting from Word itself; the owner's own store and disk.

What it brings:
- **«Borrar para siempre» and «Vaciar» in «Papelera».** Each thing in it has a bin beside «Restaurar», and the trash a
  «Vaciar». Both are pressed twice and have no «Deshacer»: what is deleted so also goes from its history, where only
  that each change happened, when and by whom stays. Only you can, from a device of your own; no assistant can.
  - What a conversation, an automation's run, a proposal or an assistant's request in «Auditoría» quoted of it stays in
    them, and the backups made before keep it until they expire. Deleted columns stay in the trash as before.
- **What you paste keeps its format.** Headings, lists, boxes to tick, quotes, tables, code, bold, italics and links from
  a web page, Word or a mail come into a page or a note as such. Ctrl+Mayús+V pastes the text alone, as until now.
- A file whose name Boni does not take (a dot before, a slash, too long) now goes into a table and into a message to
  Boni with its name put right, as it already did in a page.
- «Borrar» on a collection in the diagram of «Mis datos» can always be pressed, and says why it cannot delete it.
- Boni Calendar: with another «Zona horaria», every event shows at the hour it is there: one at 11:00 in Madrid is at 10:00
  in London, on the grid, in its detail, in «Hoy» and in its reminders. Changed or made from there, it is kept at that
  moment. At home nothing changes and no saved event is rewritten. An event of an outside calendar written in another zone
  (a meeting at 7:00 in New York) now shows at its hour here too.
- Boni Calendar on the phone: «Semana» is a list of its days, where each event is read whole with its hours and its
  place, instead of seven columns with a letter each. A finger sideways goes to another week, a tap on a date opens
  that day with its hours, and a long press on a day makes an event there. On the computer the week is as it was.
- **A notice on the phone opens what it is about** (task 148): touching «… falló en …», or the notice of an «Avisar» or a
  «Preguntar», opens that run, with the app closed or on any other screen. Before, it only opened Boni.
- **A «Preguntar» is answered on the notice itself**, on the phone: «Sí» and «No», or up to three short options, each a
  button, with the phone unlocked. With more options, longer ones, a text or several questions, a touch opens the run to
  answer there. If Boni cannot be reached the notice says so and keeps its buttons. An «Avisar» has nothing to answer.
  - Not verified on a real phone, and by no test that draws the notice: how the buttons look there, and that the lock
    screen asks to unlock.
  - Needs both the server and Boni Android of this release; either one alone works as before.
- An automation or a run opened with no connection says «Sin conexión» with «Reintentar», and comes by itself when Boni
  is back; before, it stayed on the error.
- On the computer, a form half typed stays beside the run its notice opens; before, it was dropped.
- What Boni learns of each automation (task 129):
  - Ajustes → Decisiones has «Automatizaciones»: for each thing a step may do in a collection, how often what it asks
    is accepted, whether it is paused and the last answer, with «Quitar pausa» or «Deshacer» and «Abrir».
  - «Abrir» on a «Sugerencia» or an «En pausa» of the Bandeja goes to the exact permission of the step, on the phone too
    (where it opened nothing before).
  - «No» and «Quitar pausa» can be undone: from their notice, with Ctrl+Z or later from Ajustes → Decisiones. Each one is
    a line of «Auditoría».
  - Still missing: the card's own words of the design («¿Quieres que guarde sin preguntar?»).
- What was left to decide between Boni and Boni Calendar (task 236):
  - Boni Calendar offers under the calendars a collection of tasks that is not one yet («Tareas» no está en el
    calendario), with «Añadir» and a cross to put it away. Nothing is added by itself.
  - In Boni Calendar the Evento / Tarea selector has no name beside it, so an event of a collection with its own «Tipo»
    no longer shows two.
  - Boni on the computer has «Hoy» at the top of the sidebar: what the calendars hold today, as the phone's Inicio.
    It still opens on the page it was left on.
  - «Apuntar gasto» asks for each relation the movements have with another collection (add a «Proyecto» column to them in
    «Mis datos»), and a chart's «Proyecto o evento» filters by it.
  - In a browser, «Hoy» and the phone's Inicio open Boni Calendar, at `/calendar/` of the same server.
  - The apps work with a server not updated yet: the calendar's offer and the expense's new fields are simply not there.
- What Boni remembers from a collection you keep from the models («Opaca») no longer reaches one, not even after your
  «Sí» to «¿Lo recuerdo?»; closing the collection later has the same effect at once. Nothing remembered is lost.

## 2026-12-23 (fifty-seventh) — server 0.8.133 · Boni desktop 0.4.98 · Boni Calendar desktop 0.8.30 · Boni Android · Boni Calendar Android

What it brings is, above all, that a row opens beside its table, that what stops working says so once, that Boni asks
before it remembers something in its own words, and that nothing read from outside can hang the server. It is the first
one installed from the apps.

Needs:
- In this order: the server, the two desktop apps, the two Android apps. Only one thing asks for it: Boni's desktop app
  before the server cannot publish a chart that says its label or its value. The apps of before work with this server,
  and Android's may go at any moment.
- The server, 0.8.133, first; it replaces 0.8.132. From «Ajustes → Servidor», also on the phone, or by asking an assistant
  for it, with the owner's one-time code. **A store migration** (40 to 41): one column more in the journal of the calls to
  the models, and its index, no row touched, made by itself at the first start. The piece copies the databases with the
  server stopped, so no copy by hand is needed. It downloads its Node image the first time, so it takes a little longer.
- Boni desktop 0.4.98 and Boni Calendar desktop 0.8.30, after the server, with one button: «Actualizar», in Boni's
  «Ajustes → Escritorio». They replace 0.4.97 and 0.8.29. An AppImage goes on being replaced by hand.
- Boni Android 0.2.538 and Boni Calendar Android 0.1.182, from main, through Obtainium, last.
- Going back: the server's 0.8.132 opens the data this release leaves, with nothing to put back (checked in both
  directions on an invented account of 7,700 entries, 40,000 operations and 45,000 actions). One thing it does not
  understand: an automation published with a chart that says its label or its value does not run there until this
  release is back, or until both are left unchosen.

For him to look at, because it changes what he sees:
- **«¿Lo recuerdo?»** comes to the Bandeja: what Boni used to save in words of its own, unused, now waits for a yes.
- **Notices that something stopped working** can come in the first hours, for what was already failing without saying so.

Not verified: the apps on a real phone; a notice from a real mailbox or a real provider that refuses; how a real model
follows the new way of remembering; how much memory the bounded readings take on the server itself; the owner's own store
and disk.

What it brings:
- **A row opens beside its table.** Pressing a row in a table, a board, a list, a gallery or a calendar of Boni opens it in
  a panel on the right, with the table still in sight and where it was. Press another row and it takes its place: nothing
  written in the one before is lost.
  - «Agrandar» shows the row in full, with what was being written; Atrás returns to the table. Esc or the cross closes the
    panel, and the row it showed keeps the focus.
  - In a narrow window the row covers the table, which is where it was when it closes. On the phone a row takes the
    screen, as before.
  - A new chart asked for with «/» inside a note goes in that note, no longer in the page opened before it.
- When something Boni does alone stops working, it says so once, on the phone and on the desktop, and once more when it
  works again: what it is, why and what to do. Until now a mailbox that refused the password was only seen in
  «Ajustes → Correo».
  - It covers the mail, the external calendars, the models (a key refused, no credit, a model withdrawn, the month's
    budget spent), the daily copy, the phone's notices, and the automations on a schedule, whose return is now told too.
  - What does not pass by itself, as a refused password, is told at once; a network cut, only after an hour, and what
    one cut takes down comes in one notice. If the cause changes to one he must put right, that is told too.
  - The server's log says each failure and each return in one line that starts with `health`.
- A mailbox that refuses the login only for a while (too many connections) is no longer taken for a wrong password.
- «¿Lo recuerdo?»: when Boni wants to remember something in words of its own, it asks first, under the message it comes
  from and in the Bandeja. «Sí» keeps it, «No» keeps nothing and those words are not asked again, and «Cambiarlo…» lets
  you write it your way; each can be taken back with «Deshacer». Until now Boni saved it without asking and then never
  used it.
  - What you ask it to remember in your own words is still kept at once.
  - What was saved without asking before this stays in «Memoria», unused as until now.
  - Still to come: «Memoria» split into «Sobre ti» and «Hechos», and a yes that goes to the settings of an extension.
  - It starts when the server is updated. Until then the apps work as before.
- When a provider refuses the account (no credit, the spending limit reached, a key it does not accept), another model
  you already evaluated answers, through another connection, instead of everything that uses it failing.
  - It says so: under the chat's answer, in the run («Modelos» in the Registro, «Lo que hizo» in an automation's step),
    under the row in Ajustes → Modelos and in the notice that something stopped working. Each says which model
    answered, in place of which, and why.
  - One you have not evaluated is never used, not even the server's. «Decisión» stays with Jev.
  - The chosen model is asked first every time, so it answers again as soon as its provider accepts the account.
  - Any other failure (no answer, an overloaded provider, a bad answer) fails as before.
- An attachment, a mail, an external calendar or a model's answer can no longer hang the server, nor make it hold more
  than a bounded amount. A file made for it (a PDF or an old `.xls` of a few KB, a calendar with thousands of series)
  could stop the server for good until now; the worst ones tried are now read in a second or two. What passes a limit
  is read up to there. How much memory the reading takes on the server itself has not been measured.
  - A mail that cannot be read is kept all the same, with its sender and subject, and says so.
  - Ordinary mails, files and calendars are read as before.
- In «Automatizaciones», «Responder» shown as «Gráfica» now says which field is the label («Etiqueta») and which is the
  value («Valor»), so a table of years and amounts draws the amounts by year instead of the years as amounts. Charts
  that already exist look the same until one of the two is chosen.
- Boni Calendar and short cuts of the network:
  - **What is changed during a cut goes by itself** when the network is back, without another change or a reload, and once
    each. Meanwhile the line under the month says «Sin conexión · 2 cambios por enviar», and Settings no longer says «En
    directo».
  - **A value that cannot be saved says so**: «No se guardó «seis»: no vale para «Créditos»», and the field goes back to
    what it had.
  - A repeated event half typed as the window closes: when it opens it asks again which events, and saves the text.
  - «Lugar» shows only in calendars that have where to keep it.
  - A field renamed in Boni is still its property in the calendar, with its new name and its values.
  - The same calendar renamed in two tabs: the last name stays, and that tab says which one it replaced.
- **«/Página» in a row's note** makes the page and leaves its link in that note. It used to act on the page opened
  before, or do nothing with none. The page goes at the top of «Páginas». «Chat de la página» is no longer offered in a
  row's note, which has no chat.
- On the phone, with a keyboard, the arrows, Inicio and Fin go through the options of «Más».
- A date that does not exist (31 February) in a proposal no longer shows, as that day's, what an external calendar has on
  3 March; and adding days to one is an error, instead of counting from 3 March.
- On the server's console, `sandbox-check` and `conciliacion-check` use the day of Boni's zone, not the UTC day.
- In an automation's «Preguntar», changing the answer from «Una opción» to another kind takes its options away with it.
  They used to stay in the draft, out of sight, and it could not be published. The same for any setting of a step that
  depends on another one.
- Both desktop apps run on Electron 44.9.1, which stops trusting a set of compromised certificates. The tools that
  build, test and package the apps move to the versions that close their known security problems too (Vite, happy-dom,
  node-tar, cross-spawn, undici, ws and others). Nothing else in the apps changes.
- The server is built on an exact Node image (24.24.0 now), so Node's and Alpine's security fixes arrive with a release; until
  now the server's machine went on with the image it had the first time. Each release looks whether there is a newer one
  and takes it in (task 233).

## 2026-12-23 (fifty-sixth) — server 0.8.132 · Boni desktop 0.4.97 · Boni Calendar desktop 0.8.29 · Boni Android · Boni Calendar Android

What it brings is, above all, the small problems of the December testing campaign, the dates past midnight, the keyboard
and the screen reader, and the mails «Leer correo» lost. It is also the last one installed by hand: the next ones are
installed from the app, the server's from the phone too.

Needs:
- In this order: the server, the two desktop apps, the two Android apps. Boni, on the desktop and on Android, must not go
  before the server: with the server before, «Duplicar» in a table makes an empty row (checked), and a chart's category
  does not open its movements. Boni Calendar's apps may go at any moment, and the apps of before work with this server.
- The server, 0.8.132, first; it replaces 0.8.131. **A store migration** (39 to 40): two indexes, no row touched, made by
  itself at the first start. The day's sealed copy is enough; installed without the piece below, a copy by hand of
  the account's store with the server stopped is worth its minute, as before every migration.
- To install the server from «Ajustes → Servidor»: the piece `boni-update` set up beside it, once (`docs/servidor.md`,
  «Actualizarse»). The screen comes with this release, so this one is asked of the piece itself or installed as before;
  the next ones, from the app or by asking an assistant for it, always with the owner's one-time code. The piece copies
  the databases with the server stopped, so no copy by hand is needed, and nothing new has to be installed for it.
- Boni desktop 0.4.97 (`release/boni_0.4.97_amd64.deb`), after the server; it replaces 0.4.96.
- Boni Calendar desktop 0.8.29 (`release/boni-calendar-desktop_0.8.29_amd64.deb`), with it; it replaces 0.8.28. Both are
  installed by hand this last time, and both are needed for the button: from the next release, «Actualizar» in Boni's
  «Ajustes → Escritorio» installs the two. An AppImage goes on being replaced by hand.
- Boni Android 0.2.532 and Boni Calendar Android 0.1.173, from main, through Obtainium, last.
- Going back: the server's 0.8.131 opens the data this release leaves, with nothing to put back (checked in both
  directions on an invented account of 7,700 entries, 40,000 operations and 45,000 actions). One thing it does not
  understand: the figure «Cambios de las IAs» of the page «Uso de la IA» says it cannot be computed until this release is
  back. Boni's apps go back with the server.

For him to look at, because it changes what he sees of his data:
- **«Cambios de las IAs»**, in «Uso de la IA», counts only what an AI changed: it counted everybody's changes, so the
  figure goes down.
- **«Leer correo»** reads again, after the new ones and with at most 50 of the day's 150 calls, the mails that failed in
  the last 30 days: late proposals may come to the Bandeja for some days.
- **What the models have spent this month** can move by the calls of the first hours of the 1st.

Not verified: the apps on a real phone; the server's image, built only where it is deployed; the migration on the owner's
own store and disk; the first real update by the piece `boni-update`; the first run of the workflow that publishes the
desktop packages.

What it brings:
- 68 small problems of the test campaign no longer happen in Boni: the page editor, tables and views, charts, «Mis datos», images, the trash, limits and dates.
  - **Nothing is lost**: a file with a very long name, or one that starts with a dot, is kept under a name Boni takes,
    and one that is not kept says why; a page's name over 120 characters stays whole and says it is not saved; a done
    task turned into a list and back is still done; the first letters typed in a cell are all kept. After deleting a
    block from its menu, «Deshacer» brings back that block alone: what was written since stays, and another page opened
    meanwhile is not written over.
  - **The editor**: icons in a block's menu and in «/», and the block lit while its menu is open; a closed
    «Desplegable» goes with all it folds; Ctrl+Retroceso joins lines; Arabic and Hebrew go from right to left; the link
    to a page in the trash offers «Restaurar». On the phone a block's menu is a sheet from below.
  - **Tables**: «Duplicar» in a row's menu; a row brought back is where it was; a filter taken off has «Deshacer»; a
    cell with several dates is edited; a month has its weekdays; cards say what each value is.
  - **Charts**: a value is written only where it fits; axes in the app's language («2,5 mil»); amounts with their
    currency and durations in hours. On the phone, one «Volver», step by step, and a category opens its movements. An
    expense just saved has «Deshacer», also when it was saved with no connection.
  - **«Mis datos»**: the diagram opens to be read, with every relation's name in sight; moving a collection has
    «Deshacer»; one that cannot be deleted names the collection inside it.
- Boni Calendar, the small problems of the testing campaign (task 224):
  - The week: seven whole days with no strip of the next, the hours whole and never under the current time, a «+N» with its
    list where many events coincide, and an event over midnight says its real hours and that it goes on. The number of the week
    is right with weeks from Sunday, and is in the month and the small month too.
  - The detail: dates as «Mar 22 dic ’26» and «21 dic 2026, 18:44», the app's own date picker, «21h» and «3 p. m.» are read
    and an impossible hour is said, a link without «https://» is completed, names on one edge and values on another, and undo
    leaves it open.
  - Deleting a series says how many events went; dropping an event where it was leaves nothing to undo; proposals are not chosen
    with the rest; an external calendar taken away comes back with «Deshacer»; a setting is kept as soon as it changes.
  - The small month is one Tab stop with arrows; the sidebar folds by itself in a narrow window; Settings and «Propiedades»
    share one look, with short texts; the light theme is light from the first moment.
  - The phone: «+N», the notices and the corner of the hours are for a finger, «Abrir como ventana» goes back to the sheet, and
    the help tells the gestures.
  - The description of a Google event is read as clean text. English: «1 week», «Del», «1 Dec».
- Boni: durations in tables read «45min», «1h», «1h 15min», as in the calendar; several English texts.
- 83 more small problems of the test campaign no longer happen in Boni: the sidebar and getting around, «Buscar»,
  «Automatizaciones», «Ajustes», the conversation, the Bandeja, the phone, the light theme, dates and speed (task 225).
  - **The sidebar**: its right edge is dragged (double click puts it back), what is folded stays folded after a reload,
    «Buscar» and Boni's places stay in sight, and every row has one edge and one size. A reload comes back to the screen
    you were in. The browser's tab says the page's name.
  - **«Buscar»**: a reader says the marked result, notes of one name say how they begin, and a title made only of signs is
    found.
  - **«Automatizaciones»**: Ctrl+A takes every step, arrows and Enter work in «Buscar un paso», a step nothing leads to
    says so, and one deleted in another tab offers «Restaurar». «Ejecuciones» says what each run did, when and how it
    ended, and a click opens it.
  - **«Ajustes»**: one look in every tab, all of them in sight on the phone, no opening paragraphs; taking a model off has
    «Deshacer»; the user's name may be typed with any capitals.
  - **The conversation and the Bandeja**: a model has its name («Claude Opus 5.5»); `Ctrl+Z` takes back the last decision
    and the focus goes to the next card; the panels of the right are one size; «Señalar» works in «Mis datos».
  - **The phone**: 48 px for a finger; «+» and back with nothing written leaves nothing; a notice covers neither the box
    nor an open sheet, and a deletion says what was deleted.
  - **With no connection** everything says «Sin conexión», for as long as it lasts, and nothing says it is empty.
  - **Dates** are «Hoy, 21:40» or «21 dic, 21:40» everywhere, and the small texts and hints have more contrast.
  - **Speed**: the first load sends 0.6 MB and no longer 2.8, and a long note sends only what changed in it.
  - The names of files show hidden characters, and those of the export are ones Windows takes.
- In the light theme the edge of every field and a switch that is off are seen clearly: the empty «Comercio» of «Apuntar
  gasto», «Buscar un paso», the box you write to Boni in. The dark theme stays as it was (task 225).
- An automation that came from the former format says «Volver al formato anterior», and its notices say the same: «flujo»
  is no longer read anywhere in the app.
- «Ajustes → Servidor»: the server's version, the newest published one, and installing it from there, also on the phone, with
  the owner's one-time code; it says each step and, if the new one does not start well, that the one before is back with
  the data of before (task 230). Until the piece that installs is set up beside the server, it says that the server is
  updated by hand.
- The server can also be updated by asking an assistant for it («actualiza el servidor»), with the owner's one-time code: Boni's
  MCP has `server_status` (what runs, what is published, how the last update ended) and `server_update` (task 233). Without a
  good code nothing is installed, whatever the assistant has read, and the code is kept nowhere.
- «Ajustes → Escritorio → Las apps de este ordenador»: when the server is newer than Boni or Boni Calendar on this
  computer, a notice says it and «Actualizar» downloads both, asks for the system's password once, installs them and opens
  them again (task 232). Both apps of this release are installed by hand one last time: the button is in Boni, and only
  this Boni Calendar knows how to start again when asked.
- From this release on, each release publishes both desktop packages on GitHub by itself (`.github/workflows/desktop.yml`).
- A mail that «Leer correo» could not finish reading is no longer lost: when the day's 150 calls ran out halfway, when 20
  questions were already waiting for an answer, or when the model answered badly, Boni reads it again by itself.
  - The mails that failed this way in the 30 days before the update are read too, a few each day, after the new ones.
  - The cap of the day (150) and the 20 questions stay as they were. A mail that fails three times stays in «Fallos».
- «Reintentar» works on a run that started with a mail; it was always refused.
- The last dates that went by another day than the owner's no longer do, just past midnight and on the days the clocks
  change (task 227):
  - What the models have spent this month, its days and its budget start at the owner's midnight on the 1st, not one or
    two hours later; a budget that was spent opens again then. On the day of the update the month's figure can move by
    the calls of those hours.
  - «Ayer» in «Ejecuciones», «Papelera» and an automation's versions, and in the notice of the mails an automation did
    not take, is always the day before.
  - The export's file name and the date inside it are today's past midnight.
  - The rules that close records to the AI by date use the server's time zone wherever the apps and the assistants read;
    in Madrid nothing changes.
  - Boni Calendar's palette puts an all-day event in its place when it orders what it finds by nearness.
- Boni with the keyboard alone or a screen reader (task 228): a page's number says its name and its value, and Enter on
  it opens the rows it counts, as a click does; in «Recortar», Tab goes to each corner of the box, the arrows resize it
  from there (with Shift, faster) and its size is said. Nothing looks different, except the words that explain the crop.

## 2026-12-23 (fifty-fifth) — server 0.8.131 · Boni desktop 0.4.96 · Boni Calendar desktop 0.8.28 · Boni Android · Boni Calendar Android

What it brings to the apps is, above all, the fixes of the testing campaign of December: its critical problems, its
high ones and its medium ones. It is the first release that goes out from the public repository. The fifty-fourth
(0.8.130) was prepared and never deployed: this one replaces it, and nothing of it is lost.

Needs:
- Everything of this release on the same day, in this order: the server, the two desktop apps, the two Android apps. An
  app of this release with the server before does not save what is changed in «Propiedades del calendario», does not
  open «Papelera», does not bring back a deleted chart nor keep the colour of a list's value, and is refused a note of
  more than 200,000 characters. An app of before with this server shows empty a page with a table whose columns were
  moved or that is sorted by two fields, and a phone that sends with the app closed can write over a page changed
  meanwhile elsewhere.
- Until everything is updated: no change of a repeated event with «Todos los eventos» or «Este y los siguientes» (the
  apps of before can change other series), and none in «Propiedades del calendario» from an app already updated.
- The server, 0.8.131, first; it replaces 0.8.129. No store migration since 0.8.127 and none in `system.db`: the first
  start does nothing long. The day's sealed copy is enough to go out; a copy by hand of the account's store, with the
  server stopped, is worth its minute because so much of what writes the data changes.
- Boni desktop 0.4.96 (`release/boni_0.4.96_amd64.deb`), after the server; it replaces 0.4.94 or 0.4.95.
- Boni Calendar desktop 0.8.28 (`release/boni-calendar-desktop_0.8.28_amd64.deb` and the AppImage), after the server;
  it replaces 0.8.26 or 0.8.27.
- Boni Android 0.2.518 and Boni Calendar Android 0.1.160, from main, through Obtainium, last. Each merge publishes its
  APK by itself, so Obtainium has been offering them since before this release: they wait for the server.
- Going back: the server's 0.8.129 opens the data this release leaves, with nothing to put back (checked with both
  versions, one after the other, on one invented account of 400 rows). Two things it does not understand: a page whose
  table uses what this release adds (sorted by two fields, columns moved, grouped by weeks or months, the new filters
  by date) shows empty, and must not be written in until this release is back, when it shows whole again; and a
  collection with a «Lista» column that has no values takes no new columns. The apps go back with the server.
- An evaluation of a model kept as «0 de 23» by mistake is put right by evaluating that model again.

For him to look at, because it changes his data:
- **A repeated event** changed with «Todos los eventos» and with «Este y los siguientes» in Boni Calendar: only the
  events of that series change.
- **«Propiedades del calendario»** saves in the account now: a new property becomes a column in Boni once an event has a
  value in it.
- **A column that changes kind** converts its values, and asks first only when some would be left empty.
- **«Papelera»** keeps everything deleted, in one place, with «Restaurar».

Not verified: the apps on a real phone; the server's image, built only where it is deployed; this release on an account
of his size.

What it brings:
- The eight critical problems of the test campaign's report, each with its regression test:
  - Boni Calendar: changing a repeated event with «Todos los eventos» or «Este y los siguientes» changes only the
    events of that series, never another series or a loose event.
  - Boni Calendar: a change the server refuses no longer takes the other waiting changes with it: only the refused
    one is dropped and said, the rest are sent in order. Removing an event another device already removed is no
    longer a conflict, a deletion undone never ends in the trash, and a later change of the same event never writes
    over what another device changed.
  - Boni Calendar: a title or a place over 10,000 characters is not saved and the field says «Máximo 10.000
    caracteres»; Esc, the phone's back or a click elsewhere keep the text there until it is shortened (the cross
    leaves it). The palette and «Duplicar» keep to the limit too. The server answers such a request as refused with
    its reason, not as an error. A new event without a title but with something else written in it is kept.
  - Boni Calendar: «Cerrar sesión» removes the external calendars and their copies from the device, and the next
    account that signs in starts with its own. Another open tab never brings them back, the device's own calendars
    that no account got stay, and a device that signed out with an earlier version forgets them when the app opens.
  - Boni, pages: a page over a limit (a text, a heading, a code block, a button, the name, the number of blocks)
    keeps what was typed, says «Sin guardar» with the limit it passes, and is saved once it is back within it; the
    saved copy is never opened over text that is not saved.
  - Boni, pages: the same page changed in two tabs or devices keeps both changes: the page is saved with the version
    it started from, and when the server has a newer one both are joined block by block («Página combinada con otros
    cambios»). Ctrl+Z after that never takes out what was written in the other one.
  - Boni, tables: changing a column's type to one that would empty values says first how many («¿Vaciar N valores?
    Pulsa otra vez»), says afterwards how many it emptied with «Deshacer» (refused if a value of
    the column was written since, also for what Boni or an assistant did), and the table shows the values as they are.
    Boni's assistant and an assistant by the MCP are refused such a change with how many, and do it only with
    that number.
  - Boni, tables: a date with an hour opens in its cell with the hour the cell shows, and saving it keeps that hour; one
    left half written keeps the date it had.
- Left for the queue: after a failure of the network, Boni Calendar's waiting changes are sent again only at the next
  change or sync, with no retry of their own; a column's change of type whose answer never came is said without
  «Deshacer»; two browsers of one account are one device for the calendar's conflicts; dates in a table are written in
  Spanish with the app in English.
- What was typed or deleted in Boni no longer goes or changes in silence in 18 cases the test campaign found. Not
  covered yet: the text of one note written in two tabs at once, where the last one saved still wins.
  - **«Papelera» keeps everything deleted**: pages, rows, notes, files and conversations, with where each was and when
    it went, and «Restaurar». Deleting a conversation has «Deshacer», and a file that pages show asks first. A page
    comes back with its subpages under it.
  - **Cells**: what does not read («doce» in a number, 29/02/2027) is said and the value before stays; «2.500» is two
    thousand five hundred in Spanish, «Apuntar gasto» included; «1h30» is an hour and a half; «24/12/26» is 2026;
    «ejemplo.com» gets its https://; a text over 10,000 characters stays in its field.
  - **Two tabs or devices**: writing in a page or a row deleted elsewhere offers «Restaurar» with what was typed; an open
    table shows within seconds what changed elsewhere, and a cell or an automation changed elsewhere is never written
    over without asking.
  - **Nothing typed goes with a failure**: an expired session or a busy server keeps it on the device and sends it later;
    one value the server refuses goes back alone, not the rest typed with it; what one account typed is never sent as
    another's.
  - **Leaving a field**: closing a sheet, Back or opening another place saves the value; one that does not read is said
    and is still there. A text with lines keeps them.
  - **The editor**: Ctrl+Z after a block's menu, or after deleting the first line, undoes that and never takes letters
    from the page's name; Ctrl+Retroceso on a line's first word deletes only the word.
  - **Tables**: starting to edit a cell lets go of the chosen rows, so Retroceso no longer deletes them.
  - **«Bandeja»**: a proposal whose start is corrected keeps its duration, and none ends before it starts;
    «Aceptar» waits while a correction does not read.
  - **The phone's browser**: Back closes what is on top, asking before a half-written expense goes, and leaves Boni only
    from Inicio.
- What is written, pasted or changed in Boni no longer goes or changes in silence in 22 more cases of the test campaign.
  - **Limits**: a note takes 1,000,000 characters (it stopped saving at 200,000); a long message to Boni is not cut, it
    says how long it is and goes once it fits; a paste cut by any other field says so; names are never cut by the
    server, and «Categorias» is the same name as «Categorías».
  - **The page's text**: a picture reached with the arrows is seen chosen, and typing goes in a line after it instead of
    replacing it; pasted lines are a block each; Ctrl+Z after deleting a word gives back that word, not the page
    without the sentence; files that could not be kept are named with why, and «Reintentar» when it was the connection.
  - **Tables**: after «Nuevo» you write the new row's name straight away; a view added in another tab stays; what was
    typed in a column deleted elsewhere is kept and «Restaurar» brings the column back with it.
  - **Controls**: what a page's «Control» was set to in another tab stays when this one writes in the page.
  - **Charts**: trying «Cifra» and going back to bars leaves the months, the detail and the reference line as they were.
  - **«Modelos»**: a budget of «1.500» is read as such, and one that does not read or is out of its limits says why.
  - **Conversations and «Bandeja»**: a conversation's new name is saved by leaving it; a proposal being corrected waits as
    you left it when you go elsewhere; «Deshacer lo que hizo» in the Registro brings the proposal back, as the notice's
    «Deshacer» did.
  - **Automations**: an expression cut and pasted keeps its citations, and a click on one no longer replaces it.
  - **A narrower window**: under 640 px, and wide again, Boni stays on the same page or conversation, with the text and
    the caret where they were.
- The rest of the high problems of the testing campaign, 24 of them, in Boni and Boni Calendar (task 213).
- Tables: a collection of more than 2,000 rows is read whole, in parts, up to 10,000 («Cargar el resto» brings more), and
  while some are missing the table, its search and its filters say so; a «Lista» or «Lista múltiple» column can be made
  with no values and takes its first from the cell; a deleted column waits in «Papelera» with its values; the cell with
  the keyboard's focus is marked; a collection of files takes files with «Nuevo», with the phone's «+» or dropped on it.
- Dates: «Hoy» changes at the person's midnight, and a date with its time is on its own day and hour in the calendar
  view, the filters, the order, the groups, the figures and the automations.
- Charts: «Desde siempre» counts every row and says how many have no date; a chart on its own is drawn; a «Control» of a
  period keeps inside its box; a page's figures follow what is edited in a table.
- Automations: a condition on a field or an option that is gone is marked and named, and
  «Probar» and «Publicar» say it (what was published goes on running); the box of «Probar» opens beside its button; steps
  and arrows work from the keyboard and are named.
- Pages, inbox and phone: Esc twice and Tab leave a page's text; «Bandeja» works from the keyboard; the line being
  written stays over the phone's bar; «Historial» is a sheet on the phone; «Conversación» fits beside «Bandeja»;
  «Cerrar sesión» in the browser ends the session on the server too.
- Boni Calendar: an event chosen in the search or moved out of sight is brought into view; the second time zone sits on
  the lines of the first; events are reached, named and opened from the keyboard; dialogs take the focus and give it back.
- Not changed: a freeze of 8 to 18 seconds reported in tables of 900 rows came from the campaign's own test driver.
- The automation editor's header fits a narrow window (problem 32 of the testing campaign, task 213): what goes at the
  right takes a second line, the name keeps room to be read, and the canvas ends inside the window.
- Tables, a row's page, charts and «Mis datos» behave as expected in 48 more cases of the test campaign; the names of
  the campaign's columns, invented data, were left as they are.
  - **Tables by the keyboard**: the arrows go from cell to cell, a letter starts writing, F2 renames, and the focus stays
    where you were; a screen reader hears the column and the value.
  - **Ctrl+Z** undoes a cell, a row, a view, a column, what «Mis datos» changed or a deleted chart, also once its notice
    is gone; Ctrl+Shift+Z does it again.
  - **«Nuevo» under a filter** makes a row the filter shows. «Seleccionar todas» chooses every row. «Buscar» finds
    «Núñez» with «nunez», and looks in all of a row's values, not only its name.
  - **Views**: put in order by dragging, with «Deshacer» when one is deleted, and sorted by several fields. **Columns**:
    moved by dragging their name, in «Propiedades» or from their menu. The names of the columns and the sideways scroll
    bar stay in sight in a long table.
  - **A column's kind** changes with its values: a text's «12,5» becomes a number, its words a list's values. It asks
    first only when some would be left empty. **A list's values** have colours and an order, and one in use can be taken
    out, with «Deshacer».
  - **Numbers** are written with a decimal comma and the same decimals in the whole column, and «1.234,56» is read as such.
  - **Charts**: their values by the keyboard and with a screen reader; the editor says what is wrong beside each field,
    in your language; one deleted leaves no empty box; amounts below zero have their bar in a list of
    bars; «Lo que cuenta» shows names
    and dates, never codes.
  - **«Mis datos»**: a deleted collection comes back with Ctrl+Z, «Padre» offers only what is possible, and Esc in the
    diagram closes the card's panel.
  - **On the phone**: «Propiedades» with values that fit and are easy to touch, where Back closes only what is on top;
    «Llamar», «Escribir un correo» and «Abrir la web»; a file shows its picture; a new record opens on its name; a
    chart taken off Inicio waits under «Fuera de Inicio».
- 46 more problems of the test campaign no longer happen in Boni: the page editor, images, the trash, working without a connection, dates and limits.
  - **Writing in a page**: Ctrl+Z and Ctrl+Shift+Z put the cursor where the change was; the arrows go from the page's
    name to its text and back; Tab indents in a block of code; a Markdown table is seen as a table; `\*` keeps an
    asterisk as it is; a block dragged into a «Desplegable» falls inside; a «Cifra» pasted goes where the cursor is.
  - **The «/» menu**: «/Gráfica» puts a «Gráfica»; it opens where it fits whole; it has «Imagen» and «Archivo», which
    open the system's file chooser. On the phone it is a sheet, closing it leaves nothing behind, and the bar has
    indent, take out and redo.
  - **Images**: the part of an image that a row shows can be chosen; a small one opens large with a click and is cropped
    enlarged; a file that is no image is shown as a file. They are asked for as they come near the screen, and once.
  - **Deleting**: Ctrl+Z brings back a page or a row just deleted; a row open as a page has «…» with «Borrar»;
    «Historial» puts back a value or the text of before; «Auditoría» shows the changes made by hand.
  - **Without a connection**: the top bar says «Sin conexión» in the browser too; what could not load says why, offers
    «Reintentar» and loads by itself; «Buscar» and «Ajustes» no longer give another cause. A tab takes in what was
    done in another one when you come back to it.
  - **Dates**: filters by this week, this month, the next or last 7 days and between two dates; rows with no date go
    last; a table groups by day, week or month; the «Calendario» view shows an event on each of its days.
  - **Refused saves** say why: the limit passed or what does not fit.
  - Not in this change: deleting for good from «Papelera», opening Boni in the browser with no connection, and pasting
    with format, which need a decision.
- 51 more problems of the test campaign no longer happen in Boni: the sidebar and getting around, «Buscar», «Ajustes», signing out, English, the phone and the light theme.
  - **Back** returns to the screen you came from, in the browser and on the phone, and a list is where you left it.
    Deleting the page or the collection you are looking at opens the one above it or beside it.
  - **Pages**: «Mover a…» in a page's menu, also on the phone; «Duplicar» copies its subpages too; both have
    «Deshacer». Each deletion keeps its own «Deshacer», and the notice waits while the pointer is on it.
  - **The keyboard**: the arrows go through «Páginas» and through every right-button menu, F2 renames, Supr deletes; the
    windows and sheets keep Tab inside and give the focus back; «Saltar al contenido» is the first stop.
  - **On the phone** each record says what tells it from another (an expense: its amount, what it was and its day). A
    list has its search, its saved views and «Filtrar»; the one with days opens at today. A collection inside a page is
    that same list. «Papelera» is in «Páginas». Held sideways, it is still the phone.
  - **«Buscar»** finds collections and Boni's screens too, the best first, each with its day.
  - **Signing out** takes the account's names off the screen and off the browser, also when it was done in another tab;
    what was half written is kept for that account.
  - **In English** Boni's own pages, collections, columns, dates and amounts are in English, with one way to write them,
    and nothing shows an internal code.
  - **«Ajustes»**: every box of «Modelos» with the same margins; an evaluation that could not connect is no longer «0 de
    23»; in a browser the server's address is not asked for; «Correo» starts empty and keeps what you type.
  - **The light theme** is there from the first instant, and a chart's colours have a tone of their own in it. What is
    chosen is a tint; what has the keyboard's focus, a frame.
- Boni, the medium problems of the testing campaign in the automations, the Bandeja, the conversation, the Registro and
  what goes through both apps (task 222):
  - The conversation: while Boni answers, the list of conversations is used as ever and what is sent waits its turn, each
    message its own, also in a new conversation. A message that failed has «Reintentar», which never sends twice what
    arrived. The «Recorrido» of one that stopped says at which step and
    why, and goes back to the conversation. The list is searched without accents. «Señalar» works with `Tab` and `Enter`.
  - The Bandeja: `Esc` closes it wherever the focus is. The card follows what is being corrected: its title, its hours,
    what it overlaps. On the phone «Aceptar» at the bottom edge takes the first tap. «Corregir» groups each collection
    where it belongs.
  - No event ends before it starts: a start that moves takes its end with it in tables, in its page and in the calendar
    of Boni too, and an end before the start is not taken and says why.
  - «Automatizaciones»: the list keeps its order, offers «Ejecutar» and «Cambiar nombre» only where they work, and on the
    phone is a list that fits. What a step gave is read in words (titles, Sí or No, days). A value has the width of its row.
    The switch on the phone has «Deshacer».
  - «Registro» also has what was refused, and «Auditoría» what each person changed by hand: records, with «Deshacer», and pages and collections; it says who
    accepted a proposal and why something failed, in words.
  - Tables: a day is typed in words («mañana», «el viernes»), «/» has «Tabla nueva», a filter by a related record says its
    title after a reload, and a table of hundreds of rows answers at once.
  - An expense noted from a phone's payment is named by its concept, with no amount in its title, and says what was kept.
    Those already kept keep their title.
  - `Ctrl+Z` in the text of an open record no longer goes on to take back its title once the text is all undone.
  - The export has the pages, in `paginas/`.
  - Not changed, to be decided: Tareas and Agenda as one, the two meanings of «Tipo», what Boni opens with, and a
    project's page with its expenses.
- Boni Calendar, changes that were lost or saved wrongly without a word (task 210):
  - «Propiedades del calendario» saves in the account: the name, the properties and the link to external events. A
    change the server refuses goes back, with a toast. What the collection has is changed in Boni: a property with a
    column there is shown with its name, its type and its options, and can only be added to the calendar or taken out of
    it (the column and its values stay). A new one is named, typed and given options here until an event has a value in
    it; then it is a column in Boni, called like it. The day, the times and the tasks are shown but not changed.
  - «Descripción» shows only in the calendars that can keep it: in the others what was written was lost.
  - Esc in a field of an event discards what was typed, and a change made on another device no longer replaces what is
    being typed: saving over it says «También cambió en otro sitio», with «Deshacer». Text typed in one event no longer
    shows in the next, and closing the window with a text being typed keeps it.
  - «Deshacer» takes back only what was changed here: before, it also took back what another device or Boni had changed
    since, and removed the events made there. Deleting an event and undoing it at once brings it back.
  - An event moved to another calendar keeps the text of its note.
  - One value that cannot be saved, or an option changed in Boni, no longer makes other waiting changes fail.
  - An end time typed by mistake no longer leaves the event a day longer once it is corrected.
  - Quick create no longer turns a date that does not exist («31/02») into another day: it stays in the title. In
    English, «12/31» is 31 December. The preview says the year when it is not this one.
- Boni Calendar, more changes that were lost without a word (task 216):
  - A delete key pressed once too often after typing in an event's detail no longer deletes the event. With the event
    chosen by a click, `Supr` deletes it as before.
  - «Evento eliminado · Deshacer» goes away when `Ctrl+Z` has already brought the event back: pressing it then made
    the event disappear.
  - «Todo el día» ticked and unticked gives the event back the hours it had (until the app is closed).
  - An event deleted on another device while it is open here says so, with «Conservar» to keep it with what was being
    typed.
  - The «Avisos» menu shows whole, also on the phone.
  - An event at the hour that March's clock change skips keeps its length, also in a series: it was left at 0 minutes.
  - An external calendar over the account's limits (50 calendars, names of 200 characters, addresses of 2000) is not
    added, and the form says why. It used to stay on one device only, without a word.
  - Without a server, «Ejemplo: no se guarda» under the month says that the sample keeps nothing. On the phone the month
    no longer pushes the arrows off the bar.
- Boni Calendar, the medium problems of the testing campaign that lost no data (task 218):
  - Quick create reads «21h», «mediodía», «a las 5 de la tarde», «9 de la mañana», «en 3 días», «ayer», «3 mar»,
    «viernes 13», a date's year, a length («2h»), «22:30-01:00» over midnight, «24:00» and «todos los lunes». It makes
    exactly what its preview says, and says when a «#calendario» does not exist.
  - The end of an event with hours has its own day in the detail. A proposal's detail has «Abrir en la Bandeja de Boni».
  - The keyboard: menus go with the arrows and `Shift+F10` opens an event's; the focus stays on what was used; the
    detail closes with a change of week and `Supr` deletes only what is on screen; a notice with «Deshacer» waits while the
    pointer or the focus is on it. A screen reader says the name of every field of the detail and of Settings.
  - The grid: titles that can be read when several events coincide or began before the days in view; every press of an
    arrow counts; an event is dragged on to the next week from the edge; fewer days in a narrow window, never buttons
    squeezed; at midnight today moves in every view. The month keeps hundreds of whole-day events in their week, and a double
    click on an empty day makes one.
  - The light theme: the hours, the done events and «Eliminar» can be read.
  - The phone: the bar fits, the detail is a sheet with large controls that is pulled down to close it and leaves its event in
    sight, several events are selected with taps («Seleccionar» in the long press), and Settings goes by tabs.
    The tap that opens an event no longer presses what the detail puts under the finger («Todo el día», for one).
  - Settings: a server's address without «https://» is completed; what went wrong with a server or an external calendar is
    said in words, also with a warning in the list. «Quitar calendario» has «Deshacer», and a calendar added again keeps its
    colour. «Añadir calendario» names the collections without a date. A calendar split by a field shows its proposals under
    «Sin …» and no calendar named «[[…]]».
  - A whole series changed to «Todo el día» (or back) from a repetition that is not the first keeps the earlier ones: they
    disappeared.
  - Not changed, to be decided: an event's own time zone, and how the week shows on a phone.
- A scheduled automation now starts in the first second of its minute: the server looks at what is due on each minute
  of the clock. Before, it looked every 60 seconds counted from its own start, so «at 8:00» began at any second of
  8:00.
- Tests: the unit tests of every package run at once instead of in the order of their dependencies, the two longest
  tests of the server's «Código» do the same checks in a third of the time, the three groups of the desktop's
  «Publicar» file run at the same time outside CI, and three tests no longer wait out the six seconds of «Deshacer».
- The way of working: `make check` runs the lint, the types and the unit tests that run at once; the tests that
  bound a time and the whole e2e suites run in CI on every pull request, each on machines of its own (Boni's suite in
  eight parts, the desktop's in three, the calendar's and the timed tests in two), and both are required to merge. A change of documents
  only runs the lint and the tests that read documents, here and in CI (T-25). Nothing in the apps changes.
- CI: every GitHub action the workflows use is pinned to a fixed commit instead of a tag that can move, and each
  workflow's token can only read the code; the Android releases are published by a job of their own, the only one
  allowed to write to the repository. Nothing changes in the apps; nothing to install.
- The repository is a new one: a single commit with the files of the earlier repository as they were at the
  fifty-fourth release. The earlier repository, with its history, pull requests and releases, is kept as a private
  archive, and this one starts its pull requests again at #1. Android updates go on over the installed apps.
  Nothing changes in the apps; nothing to install.
- Nothing in the apps changes. The repository can be worked on from a Claude project: `CLAUDE.md` loads `AGENTS.md`
  and says what a thread must know, and `docs/agents/project.md` holds the project's instructions, its settings and
  its cloud environment, to paste from there. Threads run in the cloud by default, code included; one on the owner's
  computer is only for work that needs it (tasks 205 and 212).
- Nothing in the apps changes. The five largest documents of `docs/` (`automatizaciones.md`, `design-guide.md`,
  `principios.md`, `sistema.md` and `nucleo.md`) open with an index, one line per section, so a reader opens one
  section and not the whole file (task 205).
- Tests: the volume test of a note with sixty large images now bounds how long the note takes to open, by the machine's
  load, instead of giving up after a fixed five seconds; the test of the «Mapa» with 200 automations waits as long as
  its bound allows; and the test that Boni's own records read one run, not the year of runs, no longer depends on
  which test ran before it. Nothing changes in the apps; nothing to install.
- Tests: the test that the box serves the next call after one it ended no longer fails on a loaded machine: a call of
  which only the answer is checked asks for the most time a call may have, not the default second. And two tests of
  «Revisar instrucciones» no longer fail in the last hour of the day of a machine on UTC: their mail reader gets the
  zone the tests read the day of a spend in. Nothing changes in the apps; nothing to install.
- The server's documents describe the deployment in which the server has its own network namespace: each entry on
  its own internal Docker network behind its node's sidecar, both sidecars named in `BONI_TRUSTED_PROXIES`
  (`docs/nucleo.md` 11, `docs/servidor.md`). Nothing in the apps or in the server's code changes.
- Way of working: every design, and each phase of one, now says «Cuando falla»: what the person sees and what
  happens to the data at the limits, on errors, on a conflict, when empty and on the phone. Every pull request that
  changes a screen carries a table of eight things that can go wrong (the server refuses it, over a limit, no network,
  another tab changed it, reloaded halfway, Esc and Tab, Undo, mobile and English), each with the test that covers it
  or why it cannot happen, and the independent review checks each row. The check also counts new breaks of three
  accessibility rules and hand-made date arithmetic, and refuses any new one. Nothing changes in the apps; nothing to
  install.
- Way of working: the documents say how a cloud thread works now (every task by default, up to four at a time, with the
  owner's notes within reach), which model and effort each role uses (Opus 5.6 at medium effort for nearly everything),
  and that a session checks once, keeps to what was asked and is briefed with a goal instead of steps. The server's
  document explains how an assistant outside gets in over the private network with keys that open only Boni. Nothing
  changes in the apps; nothing to install.
- The method's audit of this release (`docs/method.md`): 31 done, 9 partly (M-05, M-06, M-10, M-11, M-13, M-28, M-31,
  M-33, M-40), together in the queue as task 226. Most of it is that the work moved to cloud threads and the method's
  text did not. The ten lines of this repository's way of working not yet sent to the method wait for a session that can
  write there.

## 2026-12-04 (fifty-fourth) — server 0.8.130 · Boni desktop 0.4.95 · Boni Calendar desktop 0.8.27 · Boni Android

The last release of the repository as it was: the public repository starts from this release's tree, in one commit
(task 190). The pull-request numbers (`#NNN`) cited in the repository's documents, up to and including this release
(the fifty-fourth, 2026-12-04), belong to the repository's earlier history, kept as a private archive: they do not
resolve in the public repository.

Needs:
- Nothing that runs changes since the fifty-third release: the apps' code changed only in comments, the `license`
  field of each `package.json` and the versions. No store migration since 0.8.127. So every app can wait for the next
  release that brings something, or go out now in this order:
- The server, 0.8.130: the same behaviour as 0.8.129.
- Boni desktop 0.4.95 (`release/boni_0.4.95_amd64.deb`), after the server; it replaces 0.4.94. Nothing he sees
  changes.
- Boni Calendar desktop 0.8.27 (`release/boni-calendar-desktop_0.8.27_amd64.deb` and the AppImage): nothing he sees
  changes.
- Boni Android 0.2.492 from main, through Obtainium (`boni-android` run 492 on 44e0364b, green; it replaces 0.2.485):
  the same web as the desktop. Its version is now the run's number plus a repository variable (A-50), which is not
  set, so the numbers go on as before. Boni Calendar Android: no new APK.
- Before a commit or a push in a clone of this repository, its `user.email` set to the account's GitHub «noreply»
  address, or the commit and the push are refused (T-17).

What it brings (nothing in the apps changes):
- **Ready for the new public repository** (task 190): `node scripts/clean-repo.mjs --out <folder>` builds the single
  commit of `main`'s tree outside the clone and checks it (T-22), a secret scan included.
  - Android builds are numbered by their run number plus a repository variable (A-50), so the phone keeps updating
    from a repository whose runs start again at 1. With no variable, the numbers are as before.
  - A commit is made and pushed only with a GitHub «noreply» author address and nothing personal or secret in its
    message, and CI checks a pull request's title and body the same way (T-17).
- **The owner's words leave the repository** (task 190): every decision that quoted him or was dated in his name now
  says, in a neutral voice, its rule, date, ids and what caused it, in the docs, the comments, a few test titles and
  (this release) older entries of this file. `make check` counts a new one at 0 (T-17), in the tree, the commit
  messages and a pull request's text.
- **A license, and what the public repository promises** (task 190): Boni is under the GNU AGPL, version 3 or later
  (`LICENSE`, and `AGPL-3.0-or-later` in every `package.json`). The README says that issues and pull requests are not
  accepted for now, what is not promised, and that most of the code is written by an AI assistant; `SECURITY.md` says
  how to report a vulnerability. The clean copy's secret scan is betterleaks alone, in Docker with no network, its
  findings known not to be secrets listed by rule and file in `scripts/secrets-known.txt` (T-22).
- CI: Boni's browser e2e suite runs in four parts and the desktop suite in two, each part on its own machine, so a
  pull request waits about as long as `check` (about 8 minutes) instead of 19 (task 200).
- `make check` runs only the tests that bound a time (or need the machine to themselves) alone, one by one; every
  other test of their files now runs in parallel. How a test is designed, and what checks it, is written in
  `docs/agents/tests.md` (task 199, T-23).
- The method's audit of this release (`docs/method.md`): 37 done, 3 partly (M-06, M-28, M-33), each in the queue; five
  lines of this repository's way of working sent to the method.

## 2026-12-04 (fifty-third) — server 0.8.129 · Boni desktop 0.4.94 · Boni Calendar desktop 0.8.26 · Boni Android

Needs:
- The server, 0.8.129, to deploy first. It also carries the fifty-second entry's fix (0.8.128, task 189), which was
  never deployed alone: it goes out with this one. No store migration since 0.8.127 (`packages/store/src/migrations.ts`
  changed only in comments), so the tables are as in 0.8.127. At its first start, the new drawings of «Leer correo»
  and «Revisar instrucciones» are added to his automations as a version «De Boni» (task 187, below).
- Boni desktop 0.4.94 (`release/boni_0.4.94_amd64.deb`), after the server; it replaces 0.4.93. The stop reasons in
  words (task 189) need the server and the desktop together.
- Boni Calendar desktop 0.8.26 (`release/boni-calendar-desktop_0.8.26_amd64.deb` and the AppImage): only its tests and
  comments changed (task 193), so nothing he sees changes and it can wait.
- Boni Android 0.2.485 from main, through Obtainium (`boni-android` run 485 on e9503828, green; it replaces 0.2.473). It
  carries the same web as the desktop: nothing of `apps/boni-web` or `apps/boni-android` changed after it. Boni
  Calendar Android: no new APK. The two new paths (`api/mail/authserv`, «Autenticación») already fit `Net.kt` and
  `paths.cjs`.

For him to look at, because it changes his data:
- **His own automations that start with «Llega un correo» run by themselves** (task 187, AU-220, AU-253): from this
  server, each new mail runs them after «Leer correo», also with «Leer correo» off. Past an automation's daily cap of
  model calls, the mail skips it, and one notice says how many it skipped (the next day, naming the day when the check
  comes later). Before, they could only be tried with «Probar con…». About 30 mails a day stay within the cap of 150
  calls a day.
- **«Autenticación» in Ajustes › Correo** (task 187, AU-250): once he picks his provider's server, mail from senders he
  accepted three times or more is saved under «Sí» without asking (below).

What it brings:
- **The repo no longer holds the owner's data** (task 193, T-17): docs, comments, tests and the apps' strings say «the
  owner» / «el dueño»; the invented person in tests is «Elena»; the desktop packages' author is `boni@example.com`.
  Nothing he sees changes, with two things to know. Boni desktop's backup folder, when none is saved, is
  `Copias/Boni` in his home folder, found at run time (a folder he chose is kept). Two stored codes are spelled
  «owner» now (who turned «Aceptar solas» on, a run stopped by him); the old spelling is still read, so nothing is
  migrated. Boni Calendar's desktop 0.8.26 carries the same text changes (its tests and comments only). The hashes of
  his addresses and machines left the repo for a file outside git on the laptop; elsewhere (CI) the check says in one
  line that they were not looked for.
- **Procedures as skills** (task 188, T-06): a session of this project offers `/change-cycle`, `/conformance-review`,
  `/release-prep` and `/brief-session`, each pointing to the document that holds its steps. Nothing in the apps changes.
- **A run that stopped on its model's provider says why in words, and whose key** (task 189, with server 0.8.128's
  codes): «Ejecuciones» and the editor's «Probar» say «La clave del proveedor no vale (caducada, retirada o mal
  copiada): la tuya, en Ajustes › Modelos» (or «la del servidor»), and the same for no credit, a spend limit and too
  many requests, for the «Lectora» of «Leer correo» as for an AI step; before, the «Lectora» said only «Este paso
  falló». Any other code is said with the code. A page chat whose run stopped so says the reason after «no ha
  terminado». The server and Boni desktop go together: an older desktop says that chat's
  stop with its generic sentence and the code. Nothing new is asked of the server: the words come from codes it
  already sends.
- **«Modelos» sin usos (phase FM, task 154) is «en main»**: its conformance review found all of its code in place. Left
  for other phases: «Pedir a Boni»'s proposals keep his models (AU-243, with F19) and a converted «Revisora» names
  the reviewer's model (AU-245, with F16). Not checked here: the change on his own settings, and an evaluation with a
  real model (it is his money). Nothing he sees changes.
- **An «Agente» says what it costs and what it may propose** (phase F15, task 129): its sentence under «Conexiones»
  says each write by its mode («…y proponer filas nuevas en Notas (como mucho 20), lo que decida la IA»); under «Se
  ejecuta», the rows of its last test and the run's cap of model calls, in red when «Una vez por fila» would pass the
  cap; «Lo que hizo» says the texts it cut, and a reader's step (Extraer datos, Clasificar, Resumir, Escribir texto)
  says its calls, model and time in one line (AU-200, AU-55, AU-206, AU-57).
- **«La IA» (phase F15, task 129), reviewed against its design**: four rules found done are marked so (AU-45, AU-125,
  AU-171, AU-199); renaming a step now renames it inside an «Agente»'s own code and its code tools (AU-51, AU-58); a
  run that waits for an answer and goes on reads a pause set meanwhile, now with its test (AU-203, AU-210). The phase
  stays «en curso»: what each rule lacks is in its point, and the «Analista» criterion waits for its desktop test.
- **Automatizaciones' editor** (tasks 186 and 149): Esc pressed the moment «Publicar», «Ejecutar» or «Ajustes» appears
  closes only that window and no longer leaves the editor. A field whose key is not a name («nombre completo») dropped
  in «Código» right after a dot is written `fila["nombre completo"]`. Needs the desktop app.
- **How many turns still run on the old engine, by reason** (task 184, AU-256): `cli.ts diagnose` gains a line that
  routes again each turn's saved plan of the last 90 days and counts how many would run on the new engine and how many
  on the old one, by reason and by thing (codes only, no text, collection or field). The coordinator runs it on the
  server and brings the counts: they decide question B of §5.18 and when nothing is left (AU-266).
- **A turn reads rows as the assistant saw them, and Boni's actions run on the new engine** (task 184, AU-257;
  AU-260, AU-263 and AU-264 in part):
  - a turn's rows carry each field's own label, and the option's name instead of its id;
  - an action of Boni's runs on the new engine, decided as before; one the owner must confirm waits on the same card,
    and its «Sí» goes on with the turn;
  - the screen's actions and reading a file still run on the old engine;
  - a page's button with «Hace: Acción» runs on the new engine with the page's label;
  - in `cli.ts diagnose`, the buttons are counted apart.

  Nothing he sees changes.
- **Boni's mail automations follow Boni's new drawings** (task 187, AU-221, AU-220).
  - At a deploy that brings a new drawing of «Leer correo» or «Revisar instrucciones», it is added as a version «De
    Boni». It keeps what he wrote in the steps' panels: rules, indications, examples, collections, days, models.
  - It runs at once if the one that ran was Boni's, or had the same drawing. A «Sí» of his stays only while its step
    does not change.
  - If he changed the drawing, the new one waits in «Versiones», and the list's «De» says «Boni tiene una versión
    nueva» until he publishes one.
  - A new account gets «Traer correo», «Leer correo» and «Revisar instrucciones» already as automations.
  - With «Traer correo» off, the mailbox is not looked at, and Ajustes › Correo says why. A look that finds no mail is
    no run.
  - In the automation editor, an automation that starts with «Llega un correo» has «Probar con…» beside «Probar»: a
    list of the saved mails by subject, to try it with one of them.
  - «Duplicar» of one of Boni's makes a copy that starts «Disparado por el usuario» when its trigger is one only
    Boni's can have.
  - His own automations that start with «Llega un correo» now run by themselves too (#599, next item). Not done: the
    comparison with the flow of before and «Volver al flujo de antes», which go
    with the old engine (AU-224, AU-152), and stopping its scheduler (`FlowScheduler`, AU-152).
- **His «Llega un correo» automations run with each new mail** (task 187, #599, AU-220, AU-253): each new mail runs
  them after «Leer correo», also with «Leer correo» off. Past an automation's daily cap the mail skips it, and one
  notice says how many it skipped (the next day; it names the day when the check comes later). To try: an automation
  of his that starts with «Llega un correo», and a mail that arrives. Server only.
  - Not done (AU-253 «en parte»): the editor's panel shows «150 llamadas al día · 20 por remitente · 500 en cola» for
    every automation; «500 en cola» is true only of «Leer correo».
- **«Autenticación» in Ajustes › Correo** (task 187, AU-250; the owner chose option A).
  - A select with «Ninguno» and the servers that checked his last 200 mails, each with how many («mx.ejemplo.net ·
    187»). He picks his provider's once.
  - From then on, a sender he accepted three times or more (with none of the last five turned down) whose mail passes at that server is saved alone under «Sí»
    with «Solo conocidos»; a mail that only pretends to be that sender asks.
  - Until he picks, everything asks as today. If the server he picked stops appearing in his mail, the setting says so
    and Boni asks again.
  - Only the topmost authentication header of a mail counts (#599): the one his provider's server added on arrival,
    so a header written by the sender cannot pass for it.
  - To try: he picks the server in Ajustes › Correo; this changes what is saved without asking.
- **The automations' design** (task 187): what only served to keep the automations of before is written as «no se
  hace»: the whole differential test (AU-224); «Volver al flujo de antes», «Convertir otra vez», «Formato anterior» and
  the half-made draft (AU-225); and running on both engines with «Función» and «Aplicar cambios» (AU-150). Nothing
  changes in the apps.
- **A condition after a read keeps its label on the turn's new engine** (task 184, #600, AU-258 «en parte»): turns with
  a condition after a read now run on the new engine and decide as before, with the condition's label kept in its
  branch. Nothing changes for him; nothing to try by hand. Not done: a branch that stops does not yet end the turn.
- **The method** (task 194, T-19): `docs/method.md` records the method the repo follows, with its first audit (29 done,
  7 partly, 4 missing, the last four built here). `make check` refuses a branch that changes the way of working
  (`AGENTS.md`, `.claude/`, the git hooks, the check's scripts, the workflows, the `Makefile`) without its line under
  «Changes» there, and this release's PR until its audit is recorded. Nothing in the apps changes.
- Tests: on the laptop, Boni's browser e2e suite runs four spec files at once and the desktop suite three (26 → 5.8
  and 11.5 → 3.9 minutes); CI still runs them one at a time. Nothing to install.
- **Changelog fragments** (task 198, T-20): a pull request leaves its line for the next release in a file of its own
  under `changelog/` instead of `CHANGELOG.md`, and the release collects them into its entry
  (`node scripts/changelog.mjs collect "<heading>"`). `make check` refuses a branch that writes `CHANGELOG.md` without
  adding a release, a release that leaves fragments behind, and a malformed fragment. `main` is merged into a branch
  only when GitHub says its pull request conflicts, or when a new repo-wide check lands. Nothing in the apps changes.
- **This release's method audit** (`docs/method.md`): 37 done, 3 partly, 0 missing. Still partly: M-06 (three open
  tasks say «Ahora» and seven disagree with their latest entry), M-28 (four tasks closed without a conformance table)
  and M-33 (five design documents over 100k characters with no index).

Known to be incomplete:
- AU-253 «en parte»: the editor's panel says «500 en cola» for his «Llega un correo» automations, true only of «Leer
  correo».
- AU-258 «en parte»: a branch that stops does not yet end the turn.
- Phases F15 and F16 stay «en curso».

## 2026-12-03 (fifty-second) — server 0.8.128

A fix of the server alone (task 189).

Needs:
- The server, 0.8.128. No store migration: the tables are as in 0.8.127, so going back to 0.8.127 is safe. Nothing of
  his data changes.
- Boni desktop stays 0.4.93, Boni Calendar desktop 0.8.25, Boni Android 0.2.473: nothing in the web apps, the desktop
  apps or Android changed.

What it brings:
- **A model key the provider rejects is said, and whose it is.** «Leer correo» stopped at its «Lectora» on
  `boni.model-http-401`: OpenRouter refused the key it was sent, and the code could not say which key that was. The
  account's own key («Ajustes › Modelos › Claves», «Tu clave») wins over the server's (its environment, «Clave del
  servidor»). Now a step that stops on a rejected key says `boni.model-bad-key-account` (his own: «Quitar tu clave»
  lets the server's answer, or «Poner tu clave» with one OpenRouter takes) or `boni.model-bad-key-server` (the
  server's: it is replaced at the deploy). The same for credit used up (`model-no-credit-…`) and a spend limit
  (`model-spend-limit-…`). `automations_runs` with `id: leer-correo` names it after the next run, and the server's log
  names the step and the code. The key itself is never written anywhere.
- OpenRouter's and the other OpenAI-compatible providers' refusals now use the same fixed codes as Anthropic's
  (`bad-key`, `no-credit`, `too-long`, `rate-limit`…) instead of `http-<status>`, so the chat and «Modelos» say them in
  words.
- **The mail of the failed runs is not read again by itself.** A run that failed took its mail out of the queue, so
  this server reads only the mail that arrives after it starts, once the key is accepted. The mail of the days it did
  not read comes back with «Ajustes › Correo › Volver a leer» (up to 30 days), when he chooses.

## 2026-12-03 (fifty-first) — server 0.8.127 · Boni desktop 0.4.93 · Boni Android

Needs:
- **A backup of his store before the deploy.** The server makes none of its own before migrations 38 and 39 (below):
  the copy that phase D1 seals is made after them.
- **Free disk on the server**, at least twice the store: migration 39 copies `entities` and `ops` once, and D1's move
  copies the database before moving its files out (it waits, and says so in its log, while the disk lacks it).
- The server, 0.8.127, to deploy first. At its first start, in this order:
  - **Migration 38** (task 180, D1) adds the files' columns and index: milliseconds.
  - **Migration 39** (task 173, #558) **remakes the tables `entities` and `ops`** with the long values (a record's
    text, a change's before and after) as their last columns. Every record keeps its rowid, every change its number,
    and the audit chain is unchanged. It holds the start while it copies. On an invented store of 806 MB on the
    laptop it took 1.3–1.9 s; on his server it was not measured.
  - **D1's move** (task 180, #551, `docs/datos.md` §6.1): the store's files leave SQLite for the disk. First the server
    copies the database, checks the copy and seals it (`user-<id>-before-d1-<day>.db.sealed`, kept 30 days). The
    server does not answer while it copies: right after the start line, one line in its log names the store's size
    and says so (task 166). Then it moves the files 16 MB at a time while it answers, checks each against its hash and
    empties the blobs. The next start compacts the database. On the same 806 MB store: 8 s of copy, 35 s in all, a
    peak of 941 MB of memory.
  - This changes his data. Going back to 0.8.126 after the move was not checked, and 0.8.126 does not read files on
    disk: going back is the backup.
- Boni desktop 0.4.93 (`release/boni_0.4.93_amd64.deb`), after the server: «Mis datos» shows the files, the slow
  server's notice, the page chat's figures and answers. It replaces 0.4.92.
- Boni Calendar desktop stays 0.8.25: nothing of the calendar changed (`apps/calendar-web`, `apps/calendar-desktop` and
  `packages/calendar` are as in the fiftieth).
- Boni Android 0.2.473 from main, through Obtainium (`boni-android` run 473 on f430bf5, green; it replaces 0.2.451).
  It carries the same web as the desktop: nothing of `apps/boni-web` changed after it. Boni Calendar Android: no new
  APK. `Net.kt` and `paths.cjs` did not change: the new path of «Guardar como automatización» already fits them (their
  tests now name it).

For him to look at, because it changes his data:
- **The store's files and tables at the first start** (above): that his files open («Archivos», a mail's
  attachments) and that «Mis datos» adds up.
- **His automations of the format of before that cannot be converted are off from this release** (task 187, AU-150;
  decided 2026-12-03: they are off now): nothing runs them (their hour, «Ejecutar», a page's button, a page's chat, the
  assistant), the list says «Apagada», and their editor and the conversion's band say «No se puede convertir: …»
  with the reason. Their switch cannot be turned on. Nothing of his data changes: «off» is read from the conversion's
  own row, so his switch stays as he left it, and when a later version converts, its automation starts off and he
  turns it on. The same for those started by an arriving record («lo que la inicia aún no existe en las
  automatizaciones»): after this release the old engine runs none of his. Nothing is deleted. Boni's own are not
  affected, the mail ones («Traer correo», «Leer correo», «Revisar instrucciones») included.
  - His that end up off (`boni conversion-check <account> --detalle`, read at the deploy): none. After the deploy he has 8
    automations, 6 on and 2 off; both off are his own, neither is Boni's, and none keeps the format of before. The check
    reports zeros because the conversion had already happened when the store opened.

What it brings (#548–#578):
- **Mail: «Leer correo» still does not read after this release.** Its «Lectora» fails on his account and not with
  invented data, so the cause is in his account (task 189). This release makes the failure say its code: once the
  server is deployed, `automations_runs` with `id: leer-correo` names it, and a second small deploy brings the fix.
  Meanwhile, from #574:
  - **No mail is dropped without a trace.** Off, a new mail is not read (AU-194) and the server says so once, in a
    notice and in its log. A run that cannot start leaves the mail in the queue and says so once, until a run goes
    through. A run that fails keeps its run with why, as before, and the log names the step and its code. Before,
    both dropped the mail from the queue with nothing said.
  - **The MCP says why a run failed**: `automations_runs` and `automations_test` give the code of Boni's piece
    (`boni.no-model`, `boni.budget`, `boni.model-404`…) or of an AI step (`ai.*`) instead of `other`. Boni's own
    automations converted from before (`by: preset`) are treated as Boni's: `automations_describe` names them without
    their document (their rules quote his mail), and `automations_propose` refuses to change them.
- **The store's files on disk** (task 180, D1): above. Backups seal only the files the copies lack; the files no record
  cites go 30 days after (Undo within them keeps them); «Mis datos» shows «Ficheros» and what each part takes; the
  server sizes its memory and SQLite's cache from the container's limit.
- **Reads that held the server seconds are lean** (task 173, A-49): mail, the Bandeja's calendar, «Qué ve la IA», the
  money book and Boni's map read values without the texts.
- **A slow server is said** (task 175, I-44): after 5 s, «Servidor lento · 12 s» with «La app sigue disponible»; a
  request cut at its limit says «Tiempo de espera agotado».
- **The conversation's turns run on the new engine** (task 130, F16; tasks 183 and 179): reads, rows created, replies,
  conditions, questions, readers, «por qué», writes that ask first, and lists walked item by item, each with the same
  card as before. The assistant and the MCP propose a draft automation, tried dry first («Guardar como
  automatización»). «Modificar/Eliminar» by id converts when the id comes from one collection.
- **A page's chat** (task 130, AU-137, AU-222): figures written by code, never by the model; «Se ve como» (text, number,
  list, table, chart); a run's «Preguntar» as a card in its chat, answered also by one of his rows or by a file.
- **«Revisar instrucciones»** (task 130, AU-211) also suggests new «Indicaciones» for the «Lectora» and new
  «Instrucciones» for each «Agente», measured by repeating the published step over his own cases.
- Inside:
  - A time bound in a test fails only in CI (task 182, T-11): on the laptop it is measured, said in one line and
    counted at the end of the run. Tests measure the right clock once, in `@boni/pace`, and the quarantined bounds
    are back.
  - Git refuses a commit on `main` and a commit or push of a tree `make check` did not pass; Playwright runs only
    through `make` (task 188, T-14, T-15, T-18). `make check` holds counts that only go down: tests that do not run,
    rules no test names, personal data and secrets (task 193, T-16, T-17). CI spends only what a change needs, and
    `main` reuses what its PR passed on the same tree (task 191, T-13); the desktop packages are built by the
    release with `make package-boni` / `make package`, no longer by CI on every push.
  - Benchmark of where to keep observations (task 178) and the proposal `docs/datos.md` (task 177): nothing of the apps.

Known, and in the queue: phase F16 «Lo de antes» (task 130) is in main but not finished. Its conformance review
(2026-12-03; the table is in its PR) found 8 of its 27 points done. What is left, each in its rule's «Revisión de la
fase» in `docs/automatizaciones.md`:
- **AU-152**: the old engine and its editor are still there, and with them the flows that keep the «Formato anterior»
  (and `FlowScheduler`, «Aceptar solas», `logRead`). They go when the owner says the converted ones are right.
- **Turns** (AU-143, task 184): the plans that still run on the old engine.
- **Boni's own automations** (AU-221, AU-127):
  - a new version of Boni does not yet reach «Leer correo» or «Revisar instrucciones», and nothing says «Boni tiene
    una versión nueva»;
  - the steps of «Traer correo», «Aviso del presupuesto» and «Revisar instrucciones» have no panel in the app;
  - «Duplicar» does not say that the copy loses its pieces.
- **«Solo conocidos»** (AU-250) is never true yet: it needs `trustedAuthserv`, which no screen sets, so with «Sí» every
  mail is asked about.
- **The conversion**:
  - the whole differential test (AU-224);
  - `zip`, the `case` that chooses a collection, and the `checkFlow` check (AU-223);
  - a half-made draft, `flow_drafts` (AU-225);
  - the replay on both engines (AU-150);
  - one «Lo que cambia» sentence reads «No acepta sola…» where the design says «Ya no acepta sola…» (AU-224).
- **The assistant's conversation** (AU-222, with AU-142): the card there. An «Agente» gets no example or rows from the
  review (AU-211). A chart whose label field is a number is task 185.
- **Tests** whose points are built but whose test does not run yet (`it.todo` or `test.fixme`): AU-137's «Chat»
  block in the app, AU-220's published path, AU-228's imports.

## 2026-11-30 (fiftieth) — server 0.8.126 · Boni desktop 0.4.92 · Boni Android

Needs:
- The server, 0.8.126, to deploy first. It brings store migration 37: **at its first start it remakes the table of
  runs** (`runs`, with the plan as its last column and a small summary before it; each run keeps its rowid, its plan
  and its mark). This changes his data. It reads and writes every run's plan once; on his server how long that takes
  was not measured. Going back to 0.8.125 was not checked against this migration.
- Boni desktop 0.4.92 (`release/boni_0.4.92_amd64.deb`), after the server: «Buscar» (Ctrl+K) asks the server's new
  `GET /api/data/search`, and opening from Boni Calendar. It replaces 0.4.91.
- Boni Calendar desktop stays 0.8.25: nothing of the calendar changed (`apps/calendar-web`, `apps/calendar-desktop` and
  `packages/calendar` are as in the forty-ninth).
- Boni Android 0.2.451 from main, through Obtainium (`boni-android` run 451 on 01faf7f, green, its GitHub release; it
  replaces 0.2.449). It carries the same web as the desktop. Boni Calendar Android: no new APK. `Net.kt` and
  `paths.cjs` did not change: the new path already fits them (their tests now name it).

What it brings (#544–#546):
- **«Buscar» (Ctrl+K) finds the records of every collection** (task 169), not only the pages: an event, a task, a mail,
  a file, a page of any depth, by every word anywhere in the title, accents and case aside («ana ejemplo» finds
  «Reunión TFG (Ana María Ejemplo Pérez)»). Those with the words in the title come first, then those with them only in
  their text, each with its collection's name. The wait shows where they will appear; «Sin resultados» only once the
  answer is in. Before, it only filtered the pages on the device by the whole query as one piece of their title.
- **Opening a note from Boni Calendar goes straight to it** (task 169), with Boni open or closed: its place shows the
  wait while it loads, never the page that was open or the last one kept.
- **Opening Boni, its pages and «Mis datos» stop reading every run's plan** (task 168, A-47): «Ejecuciones» is made from
  what changed, «Mis datos» counts by the index, and `diagnose` says what weighs most («lo que más ocupa»).
- Inside: the search's speed test bounds the median and the total, not the slowest search (it failed once in CI).

For the owner to look at, because it changes his data:
- **The table of runs is remade at the server's first start** (migration 37, above): that «Ejecuciones» lists his runs
  as before, with their steps and marks.

Known, and in the queue:
- **«Mis datos»**: the counts are fixed; the sizing of what each thing takes is not (task 172), so it may still be
  slow. Tasks 173, 174 and 175 hold the other slow spots of his log.
- Task 169's two changes were not tried on his real data, nor on Android.

## 2026-11-19 (forty-ninth) — server 0.8.125

A hotfix of the server alone.

Needs:
- The server, 0.8.125. No store migration: the tables are as in 0.8.124, so going back to 0.8.124 is safe (but it
  brings the hang back). Nothing of his data changed.
- Boni desktop stays 0.4.91, Boni Calendar desktop 0.8.25, Boni Android 0.2.449: nothing in the web apps, the desktop
  apps or Android changed.

What it brings (task 164):
- **A mail with a spreadsheet attached could stop the server** (since the mail's attachments are read for the reader,
  2026-11-02, with the sheet reader of 2026-10-23): the way the .xlsx reader found each row and cell took the square of
  the sheet's size on some sheets, so the server spent its whole time on one attachment and answered nothing; the
  mail was never kept, so every start brought it again. Now each sheet is read in one pass, in time proportional to
  its size, and within limits: an attached sheet unpacks to 8 MB at most, its first 2,000 rows and up to 1,000,000
  cells are read, and nothing over 20 MB is opened. Past a limit the sheet's text is left out, as a damaged sheet's
  is, and the mail is kept with the sheet as a file. The bank import keeps its own wider limits (32 MB unpacked,
  2,000,000 cells), and an archive that unpacks past them stops before it is held whole.
- The same kind of slowness in the PDF reader (a long run of digits) and in the old .xls reader (forged counts or
  looping chains in its container) is gone too.
- A row or cell written closed on itself (`<c r="A1" s="1"/>`, as spreadsheet programs write a formatted empty cell)
  is now an empty cell; before, it took the next cell's value. His statements read as before (their tests pass
  unchanged).

## 2026-11-19 (forty-eighth) — server 0.8.124 · Boni desktop 0.4.91 · Boni Android

Needs:
- The server, 0.8.124, to deploy first. It brings store migrations 26 to 36: the tables of «Automatizaciones» (versions,
  runs step by step, the scheduled hours, the waits for his answer, the decisions of a few days, the search index found
  by rowid) and, in 35 and 36, the conversion of his flows. **On its first start it converts his saved flows into
  automations** (below): this changes his data. Going back to 0.8.123 was not checked against these migrations.
- Boni desktop 0.4.91 (`release/boni_0.4.91_amd64.deb`), after the server: «Automatizaciones», «Modelos» and the
  conversion's screens. It replaces 0.4.90.
- Boni Calendar desktop stays 0.8.25: nothing of the calendar changed (`apps/calendar-web` and `apps/calendar-desktop`
  are as in the forty-seventh; `packages/calendar` only gained its timed tests' script).
- Boni Android 0.2.449 from main, through Obtainium (`boni-android` run 449 on abe8104, green, its GitHub release; it
  replaces 0.2.344). It carries the same web as the desktop. Boni Calendar Android: no new APK. `Net.kt` and
  `paths.cjs` did not change.

What it brings (#457–#541):
- **«Automatizaciones»** (tasks 126 to 129; F14b to F15): the list and the editor (the canvas, a step's «Parámetros |
  Ajustes», citing a field with «{ }»), «Probar» on the draft and on a step, the «Código» step with its connections,
  «Versiones» and «Publicar» (only a published version runs for real), «Ejecuciones» step by step with «Deshacer»,
  «Programada» at its hours, the «Agente» step and the reader steps («Extraer datos», «Clasificar», «Resumir»,
  «Escribir texto»), and «Preguntar»/«Avisar» as one step whose question waits in the Bandeja.
- **His flows become automations** (task 130; F16): converted when the server starts, the old engine asleep and
  nothing of the flows removed. A converted one says «Convertida»; «⋯ → Volver al flujo de antes» puts it back on the
  old engine (decision 21), and «Convertir otra vez» brings it back with its switch as he left it. Boni's own
  («Aviso del presupuesto», «Leer correo») run as Boni's automations, with «Volver al de Boni».
- **Mail on the new engine** (task 130): «Leer correo» step by step in the editor, one card per row, Ajustes → Correo.
- **«Modelos»** (task 154): one list of the loaded models with tags, «De la cuenta», one evaluation per model, the
  step's «Modelo» and the chat's chip.
- **A page's chat is its automation** when its «Agente» does not read figures (part 1 of the switch).
- Inside: tests bounded by time read the machine's load and run alone after the rest (tasks 134, 143, 155); the test
  queue listens for Ctrl+C (task 152); a «Colección» step's change of many rows in one transaction (task 137).

For the owner to look at, because they change his data or where it goes:
- **His converted flows**: that each one does what his flow did. If one does not, «⋯ → Volver al flujo de antes».
- **More cards in the Bandeja**: every converted step that writes is born «Preguntar», until he sets a «Sí» by hand.
  «Aceptar solas» is gone (decision 30): the step's cell does it, with «Solo conocidos».
- **«Solo conocidos» asks for everyone** for now: nobody is «conocido» until his mail provider's trusted
  authentication id is set in Ajustes → Correo, which is his to decide.
- **«Evaluar» in «Modelos»** with the real models, after the deploy: his to run.

Still on the old engine, or not in this release:
- The chat of a page whose «Agente» reads figures («Leer sus cifras», his default one): part 2 of the switch.
- A flow that modifies or deletes a row by its id.
- The assistant's and the MCP's tools for automations (AU-140, AU-144): the assistant proposes flows as before.

Known, and in the queue:
- **A double run is possible** (task 162): pressing «Volver al flujo de antes» or «Convertir otra vez» while that
  automation runs does not stop the run in flight, so the other engine can start one of the same flow for as long as
  that run lasts. Not covered by a test.
- **A time bound in quarantine** (task 163): the CPU time of a page of «Ejecuciones» over a year of runs
  (`scheduler.test.ts`); the rest of that test runs.
- **Another in quarantine** (task 161): the store's cost of a record saved alone among 12,000 against among 3,000
  (`store.test.ts`); its absolute bound and the batch's still run.

## 2026-11-15 (forty-seventh) — server 0.8.123 · Boni desktop 0.4.90 · Boni Android

Needs:
- The server, 0.8.123, to deploy first. It brings store migration 25: five new tables for «Automatizaciones»
  (`automations`, `automation_drafts`, `automation_layout`, `automation_tests`, `automation_test_rows`), made empty;
  nothing of his data changes. Going back to 0.8.122 is safe: it ignores the new tables.
- Boni desktop 0.4.90 (`release/boni_0.4.90_amd64.deb`), after the server: the run's and the models' new texts (below).
  It replaces 0.4.89.
- Boni Calendar desktop stays 0.8.25: nothing of the calendar changed (`apps/calendar-web`, `apps/calendar-desktop` and
  `packages/calendar` are as in the forty-sixth).
- Boni Android 0.2.344 from main, through Obtainium (`boni-android` run 344 on 0fdb438, green, its GitHub release; it
  replaces 0.2.338). It carries the same web as the desktop. Boni Calendar Android: no new APK. `Net.kt` and
  `paths.cjs` did not change: no route the apps use is new.

What it brings (#439–#455):
- **A reader whose answer is refused is asked once more** (task 124; AU-59): with its input shortened. Refused twice,
  the run says which reader and why («no respondía a cada elemento», «traía enlaces o HTML»…), and a step shows «Se
  volvió a preguntar».
- **A provider's rejection says why** (tasks 124 and 131): from fixed codes, never the provider's own text: «la cuenta
  del proveedor no tiene saldo», «se llegó al límite de gasto…» (a 429 among them), «la clave del proveedor no es
  válida», «el modelo no existe o no está disponible», «tardó demasiado»…
- **The planner on an OpenAI-compatible API** (task 132): it is asked for JSON, and asked once more when its plan is
  not JSON. In Ajustes › Modelos, «Evaluar» runs the planner's cases with an empty inbox, and a failed case says in
  words who failed («Proveedor» or the model) and what («no devolvió un plan», «respuesta equivocada»…).
- **«Automatizaciones»** (tasks 122, 125 and 126; F14a and F14b): the design, the engine and the server's service
  below the routes. Nothing of it can be seen yet: no route, no screen.
- Inside: a calendar's poll never finds its store closed (task 123), and every `onClose` callback runs even when one
  throws.

For the owner to look at, because they change his data or where it goes:
- **«Evaluar» again with his OpenRouter models** (tasks 131 and 132): what it says when a case fails is new.
- **His morning flow**: the first real run of the reader's second ask.

Still missing:
- «Automatizaciones» has no screen nor route yet (F14b's canvas is being built).

## 2026-11-14 (forty-sixth) — server 0.8.122 · Boni Android

Needs:
- The server, 0.8.122. No store migration: the tables are as in 0.8.121 (a proposal could already be «stale»), so going
  back to 0.8.121 is safe. With 0.8.121 again, a turn brought back by undoing the correction that took it (below) keeps
  its data, but its own «Deshacer» may no longer be offered.
- Boni desktop stays 0.4.89 (`release/boni_0.4.89_amd64.deb`, from the forty-fifth; not yet installed): nothing in
  `apps/boni-web` or `apps/boni-desktop` changed.
- Boni Calendar desktop stays 0.8.25: nothing of the calendar changed.
- Boni Android 0.2.338 from main, through Obtainium (`boni-android` run 338 on 60f3945, green, its GitHub release; it
  replaces 0.2.333, not yet installed). Boni Calendar Android: no new APK. `Net.kt` and `paths.cjs` did not change.

What it brings (#435–#437):
- **«Antes te he dicho X, pero es Y» is all or nothing, after his yes too** (task 120; A-31): if the plan that took back
  the earlier turn stops at any later step (a tool's error, a limit, his «no» to another card, a question he answers in
  his own words), the earlier turn comes back as it was: its data, its proposals in the Bandeja, its «Deshacer», and no
  «Corregido». «Deshacer» on a turn whose correction went through also brings the corrected turn back.
- **A plan names nothing of an earlier turn but its turn** (task 27; A-31): the real-model run of the conversation
  (Opus 5.5, invented data) got 9 of 10; the one that failed took back the dentist's turn, then stopped on a value
  copied from the history. Such a plan is now refused and mended before anything runs.
- **On Android, what was kept is sent with the app closed, every time** (task 121; D-70): a run that sent nothing asks
  for the next one itself (30 s, doubling to 10 min), the job the app asks for on leaving runs at once, and a
  15-minute backstop runs while anything is kept. On a Pixel, 30 of 30 kills of the app sent what was kept, in at most
  145 s. Below Android 12, «Enviando lo guardado…» shows while it sends.

For the owner to look at, because they change his data or where it goes:
- **Correcting a turn** (task 120): «antes te he dicho…» that stops half-way leaves the earlier turn untouched. Not
  covered: the pencil (if its new words fail, the old turn stays undone and «Corregido»), and a question the old turn
  was waiting on does not wait again.

## 2026-11-14 (forty-fifth) — server 0.8.121 · Boni desktop 0.4.89 · Boni Android

Needs:
- The server, 0.8.121, to deploy first. It brings store migrations 23 and 24: the storage figures and the thirty
  days' activity, kept as they grow. Both only add tables and indexes; 24 fills its table once from the kept
  quarters. Also in it: the route `GET /api/data/titled` (a mention opens what it names), a new page made with the id
  the app gave it (`POST /api/pages`, D-70), the MCP's `read` by parts, and the card answers of task 27. With an
  older server the new apps still work, but a mention does not open and a «create» whose answer was lost can still
  make a page twice.
- Boni desktop 0.4.89 (`release/boni_0.4.89_amd64.deb`), after the server: the editor on ProseMirror, inline format,
  images, mentions, the card answers, «Adjuntar», what was left unsent kept and sent, and a quit that always ends.
- Boni Calendar desktop stays 0.8.25: nothing it ships changed (`apps/calendar-web`, `apps/calendar-desktop` and
  `packages/calendar` are as in the forty-fourth; only its peek's e2e moved).
- Boni Android 0.2.333 from main, through Obtainium (`boni-android` run on 681e31c, green, its GitHub release). It
  carries the same web as the desktop, plus «Adjuntar» from the phone, Boni in Android's bubble and the
  «Conversación» widget, and what was typed and left unsent sent with the app closed. Boni Calendar Android: no new
  APK. `Net.kt` and `paths.cjs` did not change: the new `api/data/titled` is under `api/data/`, already allowed.

What it brings (#413–#433):
- **The note editor is new** (task 2g; D-66): text is selected from one block to another, as in Google Docs, and the
  same Markdown is saved, byte for byte; opening a note and closing it writes nothing. Dragging selects text (whole
  blocks with Esc or Shift+arrows); Delete at a block's end joins the next; «/» shows only in the block being typed.
- **Format inside the text** (task 2f; D-67): bold, italic, strikethrough, code, links and `[[menciones]]`, painted
  over the Markdown it stays. Ctrl+B, Ctrl+I, Ctrl+Shift+X, Ctrl+K, and a menu over a selection (under it on the
  phone). Ctrl+click opens a link. Pasting is still plain text. A key pressed during a click's lift is no longer lost
  (task 117).
- **Images in the editor** (task 2h; D-69): a corner resizes one, a click shows it large (arrows, Esc), several go in a
  row (up to eight) and each is cropped in a dialog. The block's menu: «Ver en grande», «Recortar», «Quitar el
  recorte», «Tamaño original», «Separar las imágenes». Everything goes in the image's link; the file is never touched.
- **A mention opens what it names** (task 110; D-71): Ctrl+click on `[[Título]]` (a tap on the phone, or the menu's
  «Abrir») opens the record or the page with that whole title, in any collection. None: «No existe»; several: the list,
  with each one's collection and last change.
- **Every kind of card question has its answer** (task 27, second part; I-38, A-31): several boxes («Responder (n)»,
  «Ninguna»), a property's options («Más…», «Nueva…»), a number written his way («1.250,5»), a day, a file, yes or
  no; «Cambios que haría: N» before saving. An old card is checked again («Ha cambiado»). «Antes te he dicho X, pero es
  Y» offers «Deshacer lo que hizo» and takes back the earlier turn, which stays «Corregido».
- **Boni's circle on the phone** (task 115; I-39): Boni opens in Android's own bubble, from Boni's icon, on the
  conversation, with no permission asked and no notification kept; and a one-cell «Conversación» widget on the home
  screen opens it over whatever is open. Fixed with it: coming back to the app no longer put a page's «Atrás» and «…»
  over the conversation.
- **«Adjuntar» on the phone** (task 114; A-24, I-36): the phone's picker; a photo or a PDF goes up and with the message
  as a dropped file does («N %», «Subiendo», «Demasiado grande»). «Adjuntar» is also in the desktop's and the
  browser's bar.
- **What is typed is not lost** (tasks 106 and 109; D-68, D-70): another request to the same note no longer drops what
  was waiting; a server that keeps refusing is said once («El servidor no guarda «Reunión»: queda en este equipo») and
  tried hourly; a new page closed before the server made it is kept and made once; on Android what was left unsent is
  sent with the app closed.
- **Boni desktop always ends when it quits** (task 119; D-65): a window asked for while quitting (the peek made 4 s
  after a start) kept it running, hidden, through every later quit.
- **«Todas las páginas» no longer holds the server** (tasks 107 and 108; A-28, A-29): its storage figures and its
  thirty days' activity are counted from sums kept as they grow (on his NAS the storage alone held it 40 s).
- **A long note is read in parts from the MCP** (task 112; A-30): over 30,000 characters `read` gives its outline, its
  start and how to go on; `section` gives one section and `offset`/`length` a range. Shorter notes read as before.
- Inside: the shared test queue serves runs in the order they came (task 111, T-09); every timed unit test measures the
  thread's CPU, so a loaded machine no longer fails it (tasks 113 and 116); the desktop suites start their server on a
  free port and read all it prints (tasks 117 and 118); the conversation's check with a real model, run by hand under
  a hard cap on its spend (task 27, `--max-cost`).

For the owner to look at, because they change his data or where it goes, or their shape is new:
- **His notes in the new editor** (2g, 2f, 2h): his notes of 2026-11-14 (the day's backup, 3,875 with text) went
  through the engine at the release's code and none would change. What looks different without changing a byte: a
  line with two or more `boni:` images one after the other, drawn as text until now, is drawn as a row.
- **The first «Todas las páginas» after the deploy** counts the whole history once (task 107): that answer takes tens
  of seconds; the server stays free meanwhile. «Correos leídos» may go up, on purpose (task 108: it counted only a
  reader's last 1,000 actions and fell short).
- **A mention needs its accents** (task 110): `[[Reunion]]` does not open «Reunión»; with several of the same title he
  chooses.
- **Over the MCP**, `edit` with `body` is refused on a note over 30,000 characters (task 112): `old_text` or `append`.
- **Taking back a turn** (task 27): «Deshacer lo que hizo» removes what the earlier turn did, after his confirmation.
  No real model has answered «antes te he dicho…» or the new controls yet: that run is his, by hand, with his key.
- **The «Conversación» widget** (task 115): he places it on his home screen; the bubble was tried on his phone.

Still missing, from each PR's review:
- Tasks 2g, 2f, 2h: the phone's keyboard (composition) in the WebView of a real phone; a backtick with a dead key on
  a Spanish keyboard; no keys to resize an image or put it in a row; reordering inside a row and moving between rows
  only have unit tests; a body changed on another device while the note is open (`rowDocOf`) is untested.
- Task 109 (Android): what was left unsent is not always sent with the app closed: in 33 kills on a phone, once no job
  after the kill (sent at the next opening) and once a job the system did not run within 3 minutes; nothing was lost.
- Task 115: no test for a record's text sent first, or a panel with typed text asking, when the widget or the bubble
  opens the chat; `MainActivity`'s bubble paths are checked by hand only; Boni's own always-on-top circle (B) is not
  built.
- Task 114: not tried on the owner's phone with large photos or from Drive; a failed file is chosen again (its chip does
  not retry); «Compartir» from another app into Boni is not asked yet.
- Task 110: a mention naming a mail opens without a test; archived collections, the trash and system types are not
  searched (decided).
- Task 27: the new controls are not in background work yet (the Bandeja asks choice or text only); rules 2c, 4 and 5
  go with C6; the real-model run.
- Tasks 107 and 108: not timed on the NAS; deleted, moved and schema operations equal the old sums by reading the code
  only.
- Task 112: the token count is estimated; `search` does not give the part where it found the text; Boni's own
  assistant (`entities.get`) still gets the whole text.
- Rolling back to 0.8.120 is safe (it ignores the new tables), but if 0.8.121 comes back after it, the thirty days'
  activity misses the days 0.8.120 ran (the activity's cursor is shared, and 0.8.120 does not fill `activity_d`).

## 2026-11-13 (forty-fourth) — server 0.8.120 · Boni desktop 0.4.88 · Boni Android

Needs:
- The server, 0.8.120, to deploy first. The block on «Ver en el mapa», the page chat's count and its rows, the routes
  that run their action, a page's period and its tables filtered by the server, the roles of a collection, and the
  backups past 4 GB are in it. No store migration.
- Boni desktop 0.4.88 (`release/boni_0.4.88_amd64.deb`), after the server: what is typed and closed at once is kept,
  offline too (the desktop's own process keeps it).
- Boni Calendar desktop stays 0.8.25: nothing it ships changed (`apps/calendar-web`, `apps/calendar-desktop` and
  `packages/calendar` are as in the forty-third).
- Boni Android from main, through Obtainium (`boni-android` run on 84bb438, green): it carries the same web as the
  desktop. Boni Calendar Android: no new APK. `Net.kt` and `paths.cjs` did not change: the only new route,
  `PUT /api/data/types/:type/roles`, is under `api/data/`, already allowed.

What it brings (#404–#411):
- **«Ver en el mapa» on a block** (task 87, fourth part; D-62, P27): the map puts a page's block in the centre, with
  the values that filter it, its collection and who writes there. «Abrir» on a block opens its page.
- **A page's chat says how many** («en 14 movimientos», from the code) and «Ver las filas» opens those rows with the
  values it read them with. It may add a block to its page, always with a card first; Undo takes it back with its run.
- **A page's values, what was missing** (task 102; D-63): a «Periodo» control («Desde» and «Hasta», both days
  included); a table's rule over a relation («es» or «no es» a record, fixed or from a control); a page's tables are
  filtered by the server (a year of 4,003 movements: about 56 ms); a link's fixed value is written in its panel.
- **A collection's roles as tags** (task 4; D-64): on a collection's page, beside «IA», «Calendario», «Tareas» and
  «Dinero», filled when it has them and faint when it could. Each opens its roles, a field each, chosen in place;
  «Quitar» takes it away with «Deshacer». What it would hide in Boni Calendar is said before. Also `set_roles` in the
  MCP.
- **What is typed and closed at once is not lost** (task 100; D-65): a note's title and a property were lost when the
  window closed with the cursor in them; offline, everything typed was lost on closing. Now what has no answer yet is
  kept on the device and sent when the app opens and every minute; offline it stays on the screen with one notice.
  Quitting waits 1 s at most.
- **Backups past 4 GB** (task 101; A-27): files up to 1 GB and more than 4 GB in total are exported and imported
  whole, a part at a time; a file that does not come back is named with the records that point at it.
- Routes that run their action themselves (task 95, second part; A-26): Boni Calendar's add, split, colour and remove,
  and a collection's tree. «Buscar», «Añadir paso» and a turn's steps take their icons from the actions; the card of
  removing a calendar names it, and a Bandeja card says its day and time.
- Inside: the desktop e2e on a virtual screen here too, and one queue for the e2e and unit tests of every worktree
  (task 99, T-08); the backup's memory test reads after two collections (task 105).

For the owner to look at, because they change his data or where it goes, or their shape is new:
- **Make a new backup after this release** (task 101): backups made since files over 50 MB could be dropped (#394) did
  not give those files back on import. The new one does.
- **What is typed offline is sent later** (task 100, D-65): the last written wins; another device's version stays in
  the note's history. Not tried on the phone (Boni Android keeps the list asynchronously).
- **A collection's roles** (task 4, D-64): «Quitar» on «Calendario» or «Tareas» takes the collection out of Boni
  Calendar. His account already goes by roles, so for him only the new tags change. Not tried against his server.
- **The page chat adding a block** (task 87): no real model has answered in it yet (scripted planner only).

Still missing, from each PR's review:
- Task 87, fourth part: a real model answering in the chat; the AI or the MCP writing «Botón» or «Chat» blocks; more
  actions for a button; the map test with a button's run; an e2e of the added block's Undo.
- Task 95, second part: the multi-action routes (pages, the Bandeja, rows by kind, `press`, Boni Calendar's `apply`,
  v1), `data.ts`'s schema routes, mail, extensions, flows, row-ui and reminders still run their own code after the
  policy; so do the MCP's `create`, `edit`, `append`, `set_properties`, `trash`, `set_description`,
  `create_collection`, `upload_file`, `finanzas_*` and the flows' tools. The Bandeja card's date and the icons as
  drawn have no test.
- Task 102: a «Página» button's fixed value from its panel; a table cut by the server at 2,000 rows does not say so.
- Task 101: an entry of 4 GB or more is refused; a type's `.ndjson` is read whole (256 MB at most); after a failed
  import the files already brought back stay.
- Task 4: the toast's «Deshacer» leaves `calendar/byRoles` (the MCP's `undo` takes it all back); the money charts and
  the reconciliation still name Movimiento (step 3c, for a second money collection).
- Task 100: not tried on Boni Android; a new page closed before the server creates it is not kept (as before); in a
  browser a write in flight at closing is sent again at the next start.
- Task 99: sessions on branches cut before #406 do not take the queue.

## 2026-11-12 (forty-third) — server 0.8.119 · Boni desktop 0.4.87 · Boni Calendar desktop 0.8.25 · Boni Android · Boni Calendar Android

Needs:
- The server, 0.8.119, to deploy first. The policy in front of every route and MCP tool, and a page's chat, are in it.
  No store migration.
- Boni desktop 0.4.87 (`release/boni_0.4.87_amd64.deb`), after the server: a page's chat (its block and panel) and the
  caret after a draft read back.
- Boni Calendar desktop 0.8.25 (`release/boni-calendar-desktop_0.8.25_amd64.deb`): the queue of unsent changes kept on
  the device at once.
- Boni Android and Boni Calendar Android from main, through Obtainium: each APK carries its web app, so they bring the
  same as the desktops. `Net.kt` and `paths.cjs` did not change: the new `api/agent/chats` paths were already allowed.

What it brings (#399–#402):
- **The policy in front of everything that changes** (task 95, first part; A-26, P24, P25): every route that changes
  something and every MCP tool reach their registered action through the policy first. The owner's own hand on a route is
  allowed, as before. Each action says how it is undone and its icon. The owner sees nothing new.
- **A page's chat** (task 87, third part; D-61): «/Chat» puts a «Chat de la página» block on a page, a flow with a
  «Chat» trigger (a welcome, up to six buttons) and an «Agente» step (instructions and its actions). What is written
  there opens a conversation in the chat's mode in Boni's window; it may read the collections the page shows and set
  the page's values, and every figure it says is the code's, never the model's.
- Fixed: a draft read back after a restart put the caret before it, so what was typed went in front (task 97, I-35).
- Fixed: an event titled and closed at once in Boni Calendar could lose its title; the queue of unsent changes is now
  kept on the device at once (task 98).

For the owner to look at, because they change his data or where it goes, or their shape is new:
- **Assistants over the MCP are their own origin** (task 95, P24): an assistant may do what a model may in the owner's turn,
  but what would need a confirmation card is refused, because the MCP has no card. Sending a note to the trash is
  still allowed (`undo` brings it back); a flow is only proposed. Tested against a local server only before this
  release.
- **A page's chat** (task 87): its shape is new, and no real model has answered in it yet (the tests use a scripted
  planner). It sets the page's values with the model's label, undone with its run.

Still missing, from each PR's review:
- Task 95, first part: routes and the hand-written MCP tools still run their own code after the policy, which judges
  them without their real arguments; `runUndo.ts` and the way → route table are not in the actions yet; «Buscar»
  keeps its own icons; the `calendars.remove` card shows the calendar's id; the Inbox card does not say the date; no
  icons in «Añadir paso» or in a turn's steps.
- Task 87, third part: adding a block from the chat (with confirmation); a click on the chat's figure listing its rows
  (D-08); the row count in the reply; «Ver en el mapa»; the AI and the MCP cannot add a chat block; a number written
  in words is not caught; a real model answering is UNVERIFIED.
- Task 97: nothing protects `make e2e-boni-desktop` on the laptop from a real key pressed on its screen (no virtual
  screen locally); where that day's key came from is inferred, not shown.
- Task 98: account preferences and external calendars are plain requests with no queue, so a change closed at once
  may not arrive (as before); Boni's own last-moment writes (`pagehide`) were not examined.

## 2026-11-12 (forty-second) — server 0.8.118 · Boni desktop 0.4.86 · Boni Android

Needs:
- The server, 0.8.118, to deploy. Everything here is in it: a page's values and buttons, files dropped on Boni's
  window, corrections and pinned conversations, and the MCP's `edit` fix. No store migration.
- Boni desktop 0.4.86 (`release/boni_0.4.86_amd64.deb`), to install after the server: the drop of files reads the
  file from disk in the desktop's own process.
- Boni Calendar desktop stays 0.8.24: nothing it ships changed (the only change in `packages/calendar` is a function
  the calendar does not call).
- Boni Android: no new APK. Only a test of `Net.kt`'s paths changed; the upload path was already allowed.

What it brings (#393–#397):
- **A page's values** (task 87, first part; D-59): «Control» blocks hold an option or a record, a month, a number or a
  text, saved with the page and the same on every device. Numbers, bars and charts filter by them, computed by the
  server; a table's rule can take its value from one. A link «Con valores» carries them to the page it opens. «Cambiar
  valor» is in the one list (the conversation and the MCP).
- **A page's buttons** (task 87, second part; D-60): «Hace»: Formulario (as before), Acción (Crear, Cambiar or
  Borrar in a collection, with confirmation and Undo), Flujo (a manual flow, its form filled from the page) or Página
  (opens a page carrying the values). The server reads the button from the saved page, never from the app. Old buttons
  and «Apuntar gasto» are unchanged.
- **Files dropped on Boni's window** (task 85, seventh part; A-24, I-36, P23; the owner's option C): a file goes up at the
  drop, as a chip with its percent, and stays in Archivos (`conversación/<año-mes>`) whether the message is sent or
  not; up to 1 GB. In the owner's own turn Boni reads its text (PDF, csv, xlsx, txt, about 50 KB) or sends its images to
  a model that sees. Mail attachments now read PDFs too.
- **Conversation** (task 27; C1, C3, I-37): a choice card has «Otra cosa…», and «Nueva…» when its options are rows of
  one collection; a sent message is corrected with the pencil (its turn is undone whole first, or nothing is done and
  it says «No se puede deshacer»); conversations can be pinned («Fijadas»).
- Fixed: the MCP's `edit` wrote a dollar sign followed by a backtick, an ampersand, a quote, a digit or another dollar
  as a replacement pattern and corrupted the note (task 96, A-25). Every replacement in the repo is now a literal or
  a function, checked by a lint rule.

For the owner to look at, because they change his data or where it goes:
- **Dropped files go to external models** (task 85): his choice. Only a file on his screen, only in his own turn, only
  from a collection open whole to the AI, never in a flow, the background or the MCP. A real model reading a file and
  Electron's real drag and drop were not tried by the PR.
- **Correcting a sent message undoes its turn** (task 27), in his store, with what it changed outside the log
  (settings, flows) too. A typed «antes te he dicho X, pero es Y» does not undo anything yet.
- **An «Acción» button writes to a collection** (task 87): create, change or delete, with Undo, from the values of the
  page.

Still missing, from each PR's review:
- Task 87, first part: no «periodo» kind (a month only); a table is filtered in the app, not by the server, and not
  by a control over a relation; a link's fixed value is set only by the AI or the MCP; the page's chat and «Ver en el
  mapa».
- Task 87, second part: an «Acción» button names only create, change and delete, not the rest of the list; the map
  drawing a button's run is not tested; the AI cannot add buttons; Android not tried.
- Task 85: a follow-up about the same file needs its chip again; a desktop drag with no path on disk says «Falló»; a
  file over 50 MB does not come back when a copy is imported; a copy over 4 GB cannot be exported; dropping on the
  phone; the slow-upload timeout has no test.
- Task 27: questions that choose several, a number or date, a file or yes/no; «Nueva…» between a property's options;
  conversation cards checked again; the planner prompt for a corrected turn not tried with a real model.
- Task 96: the lint rule does not catch `replace.call`, `Reflect.apply` or `x["replace"]` (none in the repo).

## 2026-11-12 (forty-first) — server 0.8.117 · Boni desktop 0.4.85 · Boni Calendar desktop 0.8.24 · Boni Android

Needs:
- The server, 0.8.117, to deploy. Almost everything here is in it: the one list of actions, the Bandeja's cards
  checked again, flow drafts (a new table in each store, migration 21), the column menu's collection entries, advanced
  filters and the screen actions.
- Boni desktop 0.4.85 (`release/boni_0.4.85_amd64.deb`), to install after the server.
- Boni Calendar desktop 0.8.24 (`release/boni-calendar-desktop_0.8.24_amd64.deb`): only `data-boni-action` marks on
  its controls (task 86); nothing changes on its screen, so installing it can wait.
- Boni Android from main, through Obtainium: nothing of its own changed. A view's advanced filter applies on the phone
  in pages and tables (the WebView), not in the collection list.

What it brings (#377–#391):
- **«Revisar la guía» learns by its own settings** (task 83, D-54): «Decisiones nuevas» (how many make it look, 20 by
  default, 10–500) in its trigger, and «Correos» (how many decided mails it re-reads per guide, 20, at most 20) in
  «Medir releyendo». «Aprender» in Ajustes is still the general pause. Task 83 has nothing left but «Conversación» as a
  flow, which is F11.
- **One list of actions** (task 86, F10, three parts, D-41): pages and views, the Bandeja, «Datos», «Flujos»,
  calendars, a collection's tabs and tree, mail and extensions are actions of one list that the app, «Añadir paso»,
  the conversation and the MCP share. «Hazme una página Gastos con el gasto por categoría» makes it, with «Deshacer»;
  accepting or rejecting in the Bandeja, switching a flow or an extension on and how mail is read stay his touch. No
  route is left outside the list: the parity test alone guards it.
- **A flow's changes are kept as its draft** (task 80, D-55): in the editor, what is changed is kept on its own, on
  the server, and reaches another device; the draft never runs, «Guardar» makes it the version that runs, and
  «Descartar» goes back to it. The name changes from «Flujos» or the editor alike.
- **Pointing at more** (task 85, fourth part; A-22, I-33): with `Ctrl+Shift+E`, the map's nodes, a flow's steps and
  a paragraph of a note; the sent message keeps its chips, also after reopening. Without pointing, Boni knows the
  view, what is visible, the focus and the right panel.
- **Boni acts on the screen** (task 85, fifth part; A-23, I-34): «ábreme…», highlighting, scrolling to and filtering
  what a turn names, through the list of actions, never by clicks. A stopped run opens over the map with its step lit.
- **Boni's window moves by its bar and is kept** (task 85, sixth part; I-35): floating, it stays where it is let go,
  inside the app's window; after a restart it opens as it was, with the last conversation and its draft.
- **A column's menu as Notion's** (task 76, D-56): a click on a column's name: «Filtrar», «Ordenar», «Agrupar»,
  «Calcular», «Fijar», «Ocultar», «Ajustar texto» (saved with the view), and «Insertar a la izquierda / derecha»,
  «Duplicar» and «Borrar» (in the collection, with Undo).
- **The Bandeja's cards are checked again each time they are seen** (task 73, D-57): their day from today («Hoy»,
  «Mañana», «Ayer»), and one word if it changed: «Ya pasó», «Ya está en el calendario», «Ya hecho». «· Leído» when the
  mail was opened in the mailbox. Accepting a card whose word changed since it was seen says «Ha cambiado» and the
  card stays.
- **Advanced filters in a view** (task 75, D-58): «+ Filtro» → «Filtro avanzado», a group of rules joined by «y» or
  «o», shown as one chip «2 reglas»; read wherever a view's filter is (pages, the calendar, Boni's screen filter).
- Fixed: `main`'s CI had been red since task 73 (#391): a calendar test accepted a past proposal without the word its
  card showed. The code was right; the test now sends it, and the calendar's suite now runs on server changes (T-07).

For the owner to look at, because they change his data or their shape is in doubt:
- **«Leído» against his real mailbox** (task 73): it reads the mail's IMAP flags (never writes them); it was tested
  only against the fake IMAP server, Gmail's «Todos» path included, not against real Gmail.
- **«Insertar», «Duplicar» and «Borrar» a column** (task 76) change his collections (with Undo). Not run in the real
  desktop app by its PR (the release's desktop suite does not click column headers) nor on a phone-sized screen.
- **Flow drafts** (task 80) are a new table in his store (migration 21) at the first start of 0.8.117.
- **Dropping files on Boni's window waits for his choice** (task 85, sixth part): A, the file as a reference only
  (kept in Archivos, Boni sees its name and type); B, A plus reading text, csv, xlsx and PDF text with a size cap; C,
  B plus images and scans sent to a model that sees images. Also when it is uploaded (at the drop or at sending) and
  the size limit (5 MB, as on pages?).

Decided by the assistant, for the owner to accept or change: an advanced filter has one level of groups (Notion nests
them), one join word per group, at most 20 rules in a whole filter.

Still missing, from each PR's review:
- Task 86: what can call an action is decided by the policy for the planner and flows, but the MCP runs it with its
  own level checks; Undo is in a table, not on the action; mail checks and proposals are not undone (they wait in the
  Bandeja); the card of «Quitar calendario» shows the collection's key; icons only in «Buscar»; a real model making
  «hazme una página…» not tried (evaluations are by hand).
- Task 80: «Duplicar» a flow copies its saved version, not the draft; two devices editing at once, the last keep wins;
  the last 0.8 s of changes can be lost when the window closes (no `keepalive`); a draft over a stale base.
- Task 85: lighting what a write changed without the plan asking; the circle and window on the phone; dropping files
  (above); a quit within 0.3 s of the last keystroke may lose it; a draft's chips after a restart tested only in a
  unit test; the trigger pointed at tested only through the server.
- Task 76: Undo of an insert or a duplicate archives the column and its values, as «Borrar» does.
- Task 73: the zone is the server's, not each person's; the cost of keeping «Leído» is capped (2 IMAP commands a mail,
  20 mails a check) but not timed.
- Task 75: the phone's collection list applies no view (it applied none before); the e2e runs on stub ids (generated
  ids and his volume are in the unit tests).
- Not checked with a real model: the plans that point, act on the screen or build pages.

## 2026-11-11 (fortieth) — server 0.8.116 · Boni desktop 0.4.84 · Boni Android

Needs:
- The server, 0.8.116, to deploy. It brings the flow «Aviso del presupuesto» and what Boni tells on the map.
- Boni desktop 0.4.84 (`release/boni_0.4.84_amd64.deb`), to install after the server.
- Boni Android from main, through Obtainium.

What it brings (#374–#375):
- **«Aviso del presupuesto»** is a flow of Boni (task 83, D-53): «El gasto del mes pasa del aviso» → «Avisar».
  - Its text is the flow's now: change it in the editor. One run a month, with no model call.
  - Off, it tells nothing and Ajustes → Modelos says «aviso apagado». The cap is the same on, off or changed: at the
    budget, background work calls no model.
  - «Probar» tells nothing: it says what it would tell, with the month's figures.
  - With no budget (0 €) nothing is told any more (it said «0.00 € de 0 €» every month); Ajustes says «Sin
    presupuesto».
  - Fixed on the way: during a burst of background calls the month's spending was not read again, so neither the
    warning nor the cap acted until 30 s of calm; and «Probar hasta aquí» before a Boni flow's required step gave an
    error (also in «Traer correo» and «Revisar la guía»).
- **What Boni tells is on the map** (A-16): a node «Dispositivos» and an arrow «avisa» from every flow with an
  «Avisar» step, Boni's or the owner's, and from the conversation when a turn of it told. A run that told ends in
  «Dispositivos» and its explanation says «Avisó a tus dispositivos».
- To try: in «Flujos», «Aviso del presupuesto»: «Probar», change the text of «Avisar» and save, turn it off and look
  at Ajustes → Modelos. In «Flujos» → «Mapa», with nothing in the centre, it is joined to «Dispositivos»; a click on
  «Dispositivos» says who tells you.
- Decided by the assistant, for the owner to accept or change: on, the month's notice is never lost (when its run stops
  before «Avisar», when the account has no models or when the flow cannot be kept, the code tells as before); a flow
  that is deleted leaves the map with what it told.
- Still missing: the arrow «avisa» marked «de fuera» by the labels of what each notice carried (today only when a
  mail starts the flow; `docs/sistema.md` §4.4); «El gasto del mes pasa del aviso» does not fit the trigger's card
  in the editor (whole in its tooltip). Of task 83: when and how much «Revisar la guía» learns as settings of the
  flow (decided on 2026-11-11, not started) and «Conversación» as a flow (F11).
- Not checked: the fixes that the review of #375 asked for were not looked at by a second agent.

## 2026-11-11 (thirty-ninth) — server 0.8.115 · Boni desktop 0.4.83 · Boni Android

Needs:
- The server, 0.8.115, to deploy. It says what each thing pointed at is, from what the store holds.
- Boni desktop 0.4.83 (`release/boni_0.4.83_amd64.deb`), to install after the server.
- Boni Android from main, through Obtainium. Nothing of this release shows on the phone: pointing is the desktop's.

What it brings (#371–#372):
- **Señalar** (task 85, third part; A-21, I-31, I-32): `Ctrl+Shift+E`, or «Señalar» in the bar of Boni's window,
  makes the pointer one that points.
  - What it can take is outlined under it: a block of a page, a row in any view of a collection, a card of the
    Bandeja. A click adds it to the bar as a chip («Gráfica: Gasto del mes»); dragging takes several.
  - Boni gets what it is from the server, never from the app: a chart with what it counts and its numbers (the charts
    of «Gastos» with the same numbers the owner sees), a row and a card by reference.
  - What is closed to the AI comes only as «closed», and what is no longer there as «gone». When rows closed to the AI
    change a block's numbers, it says they are partial.
  - While it points nothing on the screen answers the pointer but Boni's window; `Esc` stops.
  - To try: on «Gastos», `Ctrl+Shift+E`, a click on a chart, and «¿qué es esto?» or «¿cuál es la categoría más
    alta?»; in a collection, drag over a few rows and ask about them.
- **What is being written to Boni is kept** when its window closes, widens or docks: a draft per conversation, with
  its text and its chips.
- Still missing of task 85 (`docs/sistema.md` §4.7): pointing at nodes of the map and at a paragraph of a note, the
  sent message showing what was pointed at, the other screen actions (scroll, highlight, filter), the circle on the
  phone. Of task 83: «Aviso del presupuesto» as a flow of Boni, and what becomes of «Aprender».
- Not tested with a real model: how the planner uses what was pointed at. If an answer ignores it, its steps in the
  Registro say what it read.

## 2026-11-07 (thirty-eighth) — server 0.8.114 · Boni desktop 0.4.82 · Boni Android

Needs:
- The server, 0.8.114, to deploy. It brings the «Función» steps, the screen as data and «Abrir».
- Boni desktop 0.4.82 (`release/boni_0.4.82_amd64.deb`), to install after the server.
- Boni Android from main, through Obtainium.

What it brings (#363–#369):
- **«Leer correo»** with one «Rellenadora» and one «Crear» for everything the Lectora finds, in the collection the
  Decisora chooses (D-49). The Decisora's panel says which collections it chooses among, and the guide's rules that
  choose for it.
- **«Traer correo»** (D-50) and **«Revisar la guía»** (D-51) are Boni's own flows, with their triggers and their
  steps on the map.
- **«Reciente»** in the conversation: the last days first, and what a mail is about (task 71).
- **The «Función» step** (task 93, D-52): an extension's function as a step of a flow.
  - In the background, its changes wait in the Bandeja as one card: «Banco · importar: 2 nuevos».
  - Accepted, it runs again and is made only if it still gives that, and Deshacer takes it back whole.
  - By hand, more than 20 rows ask first.
- **Boni over the screen** (task 85, A-20, I-30):
  - the circle at the bottom right and `Ctrl+E` open the conversation over what is open; dock it to the right,
    widen it, or close it with `Esc`;
  - with the Bandeja open, «¿qué me pide el de arriba?» answers about the first card;
  - «ábreme Libros» opens it, lit.
- Still missing: pointing at a chart (`Ctrl+Shift+E`) and the other screen actions (`docs/sistema.md` §4.7).

## 2026-11-06 (thirty-seventh) — server 0.8.113 · Boni desktop 0.4.81 · Boni Android

Needs:
- The server, 0.8.113, to deploy. It says what came out of each step, the run's own costs, who in a word, and the
  «run» reply.
- Boni desktop 0.4.81 (`release/boni_0.4.81_amd64.deb`), to install after the server.
- Boni Android from main, through Obtainium.

What you saw when you tried 36: tasks 91 and 92 (#361).

- **Only the way it took, again and again.**
  - A run on the map lights the steps that did something and, between two of them, the shortest way along the
    arrows: never the lanes it did not take.
  - What it only read is not lit.
  - A light goes along the whole way, slowly and again and again, from the mail's connector to the collection. It
    stays still if your system asks for less motion.
- **What came out of each box**, in its panel under «En esta ejecución»:
  - the mail;
  - what the Lectora found;
  - what the Decisora chose;
  - what the Rellenadora filled;
  - the Bandeja's card;
  - the record it became once accepted.

  It is said in words, never as the model's raw answer. A click on a step opens its own panel. Readings from before
  this release are worked out from the models' answers.
- **The run's own costs in orange**: on each step, «1 llamada · 0,002 US$». Under the map, «Las cifras son de los
  últimos 7 días» says the rest are the period's.
- **«Profundidad»** slides up to how deep the centre reaches («5 (máx.)»).
- **«Explicación»** replaces «Por dónde fue» and has «×» to hide it.
- **No pink arrows**: what carries a mail's words has a small mail in its words and a dotted line.
- **In the conversation**, «¿De dónde viene «…»?»:
  - says who by name («lo propuso Leer correo»);
  - draws its way under the answer, from the mail to the Bandeja and to its collection (dashed while it waits);
  - has «Ampliar» to open the map with it.

  To try: ask it of a task in the Bandeja.
- **The conversations' list** folds with the button beside «Nueva conversación» and widens by dragging its edge. Both
  are kept on the device.
- An independent review compared both tasks with the design; what it found is fixed in the same PR. Still in the queue:
  the Decisora's panel listing its collections and the guide's rules, and the editor's lane names cut to their width.

## 2026-11-06 (thirty-sixth) — server 0.8.112 · Boni desktop 0.4.80 · Boni Android

Needs:
- The server, 0.8.112, to deploy. It brings «Crear en la elegida», each step's calls, the Recorrido on the map and
  «¿De dónde viene?» for the AI and the MCP. Its store gains a column and an index (migrations 19 and 20: the step
  each model call answered in), made on its first start.
- Boni desktop 0.4.80 (`release/boni_0.4.80_amd64.deb`), to install after the server: it asks for each step's calls
  and draws the run on the map.
- Boni Android from main, through Obtainium.

What you saw when you tried 35, done in one batch: tasks 83 (#356) and 90 (#357), and «¿De dónde viene?» from task 86
(#358).

- **A run's «Recorrido» is the map.** In the Registro, on a Bandeja card (right button) and on a proposal's page,
  «Recorrido» opens the map with the run on it:
  - its flow begins with what started it (⚡ «Llega a Correos»), as in the editor;
  - its way is drawn in orange, from the mail's connector through each step it took, the Bandeja and the collection
    where you accepted what it proposed;
  - each box lights in its turn and a light runs along the arrows (still if your system asks for less motion);
  - what never ran is faded.
  The card «Por dónde fue» tells it in words, with «Detalles» (each step, what it read, the models) and «Copiar». The
  Registro keeps the words only. To try: Conversación → Registro → a reading of mail → «Recorrido».
- **One name per step, everywhere**: the editor, the map, the Registro and «Copiar» say «Lectora», «Crear», «Regla
  del remitente», never `entities.get` or «P20». Each step says in one line what it does, and why a step stopped is
  said in words («una regla de seguridad lo impide»).
- **«Leer correo» creates in the chosen collection**: a «Rellenadora» and a «Crear» per kind of thing (tasks, events)
  instead of one per collection. The Decisora chooses among the collections it may write in. The step says «La que
  elija la Decisora: …» with your collections, and the map draws its arrows to each. To try: Flujos → Leer correo,
  and «Probar» with a mail.
- **«Profundidad»**: one slider (1 · 2 · Todo) instead of «Antes» and «Después».
- **No overlaps**: a lane is named after its collection («Tarea»), an arrow's words show only where they cover no box
  or other words (the rest when you point at either end), and boxes stay above the arrows. Also with «Por flujo».
- **Each step's calls and cost** in the period, on the map and on a flow's page: «42 llamadas · 0,21 US$». They count
  from today: older calls did not keep their step.
- **«¿De dónde viene?» in the conversation and for Claude**: the planner can now ask where a record comes from (the
  flow, its mail, when you accepted it) and what waits in the Bandeja with where each proposal comes from, instead of
  searching mails with that name. The MCP has `origin` and `inbox`. To try: in the conversation, «¿De dónde viene la
  tarea propuesta en la bandeja de «…»?», or ask the same of a task that came from a mail.
- **On the phone**, «Recorrido» opens the map in «Páginas», and Back returns to where you were.
- **Readings from before this release** are drawn over the version of «Leer correo» they ran, so their way is whole
  even though «Crear en la elegida» renamed its steps.
- **Mail's words on the map** are now marked in pink (`--c5`), so they are not mistaken for a run's orange way.
- An independent review compared both tasks with the design. What it found is fixed (#359), except:
  - the Decisora's panel does not yet list its collections and the guide's rules;
  - the editor's lane names are not cut to their width.
  Decided while building it, yours to change: «Leer correo» keeps one «Rellenadora» and one «Crear» per kind of thing
  (tasks, events), plus the invitation's own, not one for everything.

## 2026-11-06 (thirty-fifth) — server 0.8.111 · Boni desktop 0.4.79 · Boni Android

Needs:
- The server, 0.8.111, to deploy: the map, «¿De dónde viene?» and «Flujos» as one of Boni's collections. Its store
  gains a column (migration 18: what an «Aceptar» applied), made on its first start.
- Boni desktop 0.4.79 (`release/boni_0.4.79_amd64.deb`), to install after the server: it asks for the map and the
  origins, which 0.8.110 does not have.
- Boni Android from main, through Obtainium.

F8, the map (task 84), with a flow's canvas that lays itself out and task 83's pieces named by what they do. You
asked to think these diagrams and the section again from scratch, usable, and not half done. (#354)

- **«Flujos» is one of Boni's collections**, with «Tabla» and «Mapa» as its views. Each flow opens on a page of its
  own («Flujos › Leer correo»); «Nuevo» makes one by hand. «Modelos» is no longer a tab: what configures the models is
  in Ajustes → Modelos again, and what they do and cost is on the map.
- **The map, computed** from your flows, the journal and the audit of 7 or 30 days. It shows the mail coming in, your
  collections, the flows (they unfold into their steps), the Bandeja, the conversation, the guide's reviewer, you and
  Claude through the MCP, and, if you ask, your pages. It reads left to right, with each arrow's verb and number.
  - Put anything in the centre (a search, or «Ver en el mapa» in a right-click menu, also on a Bandeja card), with
    «Antes» and «Después» (1 | 2 | Todo).
  - Group it by trigger, flow, collection or package; filter it (with AI, what writes, what is on, what happened,
    with pages).
  - A click opens a box's panel: what comes in and goes out, its numbers, «Poner en el centro», «Abrir».
  - The Bandeja is crossed, not counted: «Antes: 1» of Evento still says who writes in it, with what each proposed
    there.
  - To try: right-click Tarea in the sidebar → «Ver en el mapa». Then search «Correo» and pick «Después: Todo»: the
    mail's way to the Bandeja, to Tarea and Evento, and to the reviewer.
- **«¿De dónde viene?»**, in a row's right-click menu:
  - A record a flow proposed opens the map with that run drawn on it: its way lit, each step with what came of it, and
    a card with the mail, the reading, what it proposed and when you accepted it.
  - One you or Claude wrote says so in a notice.
  - To try: a task that came from a mail.
- **A flow's canvas lays itself out**: its steps downwards in the order they run, a choice's steps side by side, a «+»
  between two. Nothing of where boxes are is kept, so «Leer correo» no longer opens in a heap and looking never asks to
  «Guardar». The Recorrido draws a run the same way.
- **Boni's pieces say what they do** («Regla del remitente», «Ya propuesto», «Leer invitación», «Buscar relaciones»).
  «Probar» says what each found («Va a Tarea», «2 ya propuestos»).
- **On the phone**, «Páginas» lists «Flujos» under «De Boni»: the map to look at, a flow to try or run; nothing is
  made, renamed or deleted there.
- **Fixed on the way**: every collection opened on its first view after a restart; the Registro did not show a run
  asked for when it was older than its latest; a flow's run was called «Segundo plano».
- Still in task 84: the trigger, the model, a block and a button as boxes of their own; each step's calls and cost;
  «Ver en el mapa» on a turn of the conversation (with F9). Decided while building it, yours to change: the map opens
  whole («un solo flujo donde se ve todo»), and you are not «after» the mail (your decisions are the words of the
  Bandeja's arrows).

## 2026-11-05 (thirty-fourth) — server 0.8.110 · Boni desktop 0.4.78 · Boni Android

Needs:
- The server, 0.8.110 (deployed): Boni's pieces in «Leer correo», «Solo» matching real mail, and «Flujos» showing
  Boni's «Leer correo» as it is now (0.8.109 went first, without that last one).
- Boni desktop 0.4.78 (`release/boni_0.4.78_amd64.deb`), to install.
- Boni Android from main, through Obtainium.

Boni as a system of flows (`docs/sistema.md`, decided with «Las recomendadas», `Ctrl+E` instead of `Ctrl+J`; task 82),
and its first step: F7, part 1 (task 83), with task 70's canvas and task 63's point 6.

- **The design** (#349): what Boni does on its own becomes flows that show, one map instead of «Flujos | Modelos», one
  list of actions for the app, the AI, flows and the MCP, extensions as packages, pages with values, and Boni over the
  screen (`Ctrl+E`; `Ctrl+Shift+E` to point). The queue has its phases as tasks 83 to 89, in the order you chose.
- **«Leer correo» shows what it does around its models** (task 83). What the code did hidden around the reading is now
  steps of the flow, on its canvas and in each reading's Recorrido: «Reglas de la guía», «Lo pendiente», «Invitación»,
  «Relaciones», «Plegar hilo» and «Aceptar solas».
  - A sender the guide never reads ends the reading at «Reglas de la guía» («Acaba aquí»); no model is called.
  - These pieces only run inside a flow; the conversation's AI never gets them (P20).
  - To try: «Flujos» → «Leer correo», and a reading of the Registro on its canvas.
  - Opening «Flujos» brings Boni's «Leer correo» up to date; before, only a new mail did. If it still shows no
    pieces, it is a version of yours saved before: «⋯ → Volver al de Boni» brings Boni's. (#350, #352)
- **The flow editor**: what a trigger brings by its name («Correo», «Asunto», «Destinatarios»; never `$mail`); Boni's
  pieces under «De Boni» when adding a step to a flow a mail starts; the canvas fits when it opens (task 70); and the
  icon beside «Probar» tries the flow with a mail you choose by its subject (task 63, point 6). (#350)
- **«Solo» for the mail's proposals now recognises real mail.** It looked for the sender in the wrong place of a
  proposal, so it never found your decisions on real mail. With «Solo» on (Ajustes → Decisiones), Boni starts
  accepting alone the mail proposals like the ones you always kept as they came; with it off, nothing changes. (#350)
- Still in task 83: one «Crear» instead of one per collection («Crear en la elegida»; your «Leer correo» has 21
  steps), Boni's other flows (Traer correo, Revisar la guía, Aprender, Conversación, Aviso del presupuesto), and what
  the independent review left (each piece's settings, «Bandeja» as a step, «Probar» comparing with the version that
  runs).

## 2026-11-05 (thirty-third) — server 0.8.108 · Boni desktop 0.4.77 · Boni Android

Needs:
- The server, 0.8.108, to deploy: how readers write days, and «Mis datos»' «Padre».
- Boni desktop 0.4.77 (`release/boni_0.4.77_amd64.deb`), to install.
- Boni Android from main, through Obtainium.

Tasks 72, 74, 77 and 78: what you found trying the thirty-second.

- **A mail's «hoy», for good** (task 72). With task 67 deployed, a reader still told yesterday's «hoy a las 12» as
  today. The note asked it to say the day «as it stands now», and it copied the mail's word. Now:
  - Readers that write for you never write a relative day («hoy», «mañana», «ayer», «esta semana», «el viernes»
    without its number…). They write the day by its weekday and number («el miércoles 4 a las 12»), counted from the
    mail's date, because you read it on another day.
  - Each date they read carries its weekday.
  - The code checks it: an answer with a relative day goes back to the reader once. If one still comes through, the
    run's Recorrido says so.
  - Still to try with a real model: ask again about yesterday's mail. (#341)
- **Mail cards** (task 74):
  - In the desktop app, a card's mail opens in its own small window, as the conversation's mails do. The Bandeja
    stays as it was.
  - The two icons are each one drawing, without tiny marks: an envelope with an arrow down, and Gmail's M with ↗. On
    the phone they are as big as a finger needs.
  - Question cards about a mail have both icons too; before, only the first. (#342, #345)
- **The collections' diagram** (task 77):
  - An arrow from a collection's dot lands wherever you leave it on another collection. Before, the dots to land on
    were a pixel.
  - Left on the canvas, the arrow asks for a new collection that the first then points to.
  - The right button on a collection has Abrir, «Abrir» its parent, Cambiar nombre, Nueva colección dentro, «Sacar de»
    its parent and Borrar (only an empty one, with «Deshacer»).
  - What the diagram changes shows in «Mis datos»' table at once.
  - «Madre» is «Padre». (#344)
- **Flows** (task 78):
  - Steps connect by dragging: a dot under a step to drag from, and the arrow lands anywhere on the other step. Left
    on the canvas, it adds a new step there. Before, the dots were a pixel.
  - The right button on the canvas adds a step where you clicked.
  - «A mano» is «Disparado por el usuario».
  - Still for task 78: renaming a flow from the list, and keeping your changes without «Guardar». (#343, #346)
- In the queue, from your notes:
  - 73: the Bandeja's cards checked again when you see them.
  - 75: advanced filters.
  - 76: a column's menu as Notion's.
  - 79: a chat inside a page, which was designed (C5) but never built.

## 2026-11-05 (thirty-second) — server 0.8.107 · Boni desktop 0.4.76 · Boni Android

Needs:
- The server, 0.8.107, to deploy: Gmail threads of your mail, the views each collection keeps, and what each flow
  step gives.
- Boni desktop 0.4.76 (`release/boni_0.4.76_amd64.deb`), to install.
- Boni Android from main, through Obtainium.

Tasks 67, 68, 69 and 70: what you asked for on 2026-11-05.

- **A mail's «hoy» is the mail's day** (task 67). Ask about yesterday's mail that said «hoy a las 12h»: Boni now
  says «ayer a las 12h». The fault was Boni's, not the model's: nothing told the readers that a message's «hoy» is
  the day it was written, and the planner passed only the mail's text, without its date. Now every date a reader
  sees comes marked as it stands today («ayer», «hace 3 días»), and the readers are told to count from the mail's
  date (D-46). Still open: the extra mails a search in the conversation gave you (task 71). (#336)
- **Mail cards in the Bandeja** (task 68):
  - «Ver correo» and Gmail are now two icons at the end of the card's line. A long sender is cut with «…» and never
    hides them.
  - The mail icon opens the mail in the side panel. Nothing else changes until «Agrandar»; closing it brings the
    Bandeja back as it was.
  - Gmail's icon opens that very mail in your account, not a search. For mail from before this version, Boni finds
    its thread once, in the folder or in «Todos» if you archived it.
  - When a proposal comes from several mails of a thread, «+N correos» unfolds them, and each one opens in the side
    panel. (#337)
- **Collections like Notion** (task 69):
  - A collection's views are tabs on the left. «+» adds one by its layout.
  - A double click renames a tab; the right button duplicates or deletes it.
  - On the right there are icons: Filtro, Ordenar, Buscar, and the view's settings.
  - Filtro and Ordenar show the bar under the head: the order on the left, the filters on the right, each a chip.
    Ordenar opens with its chip's menu already open.
  - Your views are kept in your account, the same on every device.
  - Try it on a collection of yours: «+» → Tablero; then Filtro → a property → its value. (#338)
- **The flow editor gives you control** (task 70):
  - «Añadir paso» has a search and groups by what each step does. «Avisar» has its own group: type «avis» and Enter.
  - The right button on a step has Abrir, Duplicar, Probar hasta aquí and Quitar.
  - A step's panel says what goes in («Entra») and what comes out («Sale»), each with what it is. After «Probar», it
    also says what the step gave. (#339)
- **Fixed while testing:** menus and popovers near the window's edge no longer end a few pixels outside it (the
  widget's menu did), and a new page rises in once instead of twice.

## 2026-11-05 (thirty-first) — server 0.8.106 · Boni desktop 0.4.75 · Boni Android

Needs:
- The server, 0.8.106, to deploy: `system.db`'s migration 3 for the notices, and «Mis datos» as a collection.
- Boni desktop 0.4.75 (`release/boni_0.4.75_amd64.deb`), to install.
- Boni Android from main, through Obtainium.

Tasks 61 (F6b, F4b), 62, 63 and 64.

- **Boni's notices reach you with the app closed** (task 62). «Avisar» of a flow, the agent's notices and the
  budget's reach you two ways:
  - on the phone, by UnifiedPush, sealed for that device, as a system notification (channel «Avisos»);
  - on the desktop, from the tray, with the window closed.

  Open Boni once on the phone so it asks to send notifications and registers with ntfy. **A correction to the
  thirtieth entry:** «Avisar» did not reach the devices with Boni open, as that entry said. No app listened to it,
  so until now it reached nobody. (#331)
- **«Mis datos» is a collection** (F6b; you asked for the section to work like a collection's page).
  - Its page is any collection's: Tabla, Tablero, Lista, Galería, Calendario and Diagrama, «Filtro» and «Nuevo».
  - It has a row per page and collection of yours, then Boni's.
  - In the row itself you rename one, or change its mother, its level or whether it shows in the sidebar. A private
    collection is opened to the AI only from its own page.
  - «Nuevo» makes «Nueva colección». The bin deletes an empty one, with «Deshacer».
  - Things to try: a Tablero grouped by «Nivel», dragging a collection from one level to another; or filter «Escrita
    por» and switch to Diagrama, which is now as wide as the window.
  - The tree with the notes inside is gone: a collection's notes are on its own page. (#332)
- **«Programar» is gone** (F4b). The conversation could save a daily or weekly job that nothing ever ran. Ask for
  something recurring and Boni proposes a scheduled flow in the Bandeja instead. (#333)
- **What the designs ask for and is not built** is in the queue: task 63, from an audit of the designs.
- **How a phase is called done** (task 64, what you chose):
  - A merged phase is «en main»; it is «hecha» when you have tried it.
  - Before a phase is called finished, an agent that did not build it checks it against its design, point by point.
  - Every tool a model can call has a test that runs it end to end (A-18). That test found three tools no test ran,
    and they work. It also found a dead end: a memory the model writes in its own words waits for a confirmation the
    app has no place for (task 63, point 17). (#334)

## 2026-11-05 (thirtieth) — server 0.8.105 · Boni desktop 0.4.74

Needs: the server (0.8.105, to deploy: the scheduler, the new routes and the web app it serves) and Boni desktop 0.4.74
(`release/boni_0.4.74_amd64.deb`, to install). Task 61, phases F2 to F6 of `docs/flujos.md`.

- **The flow editor** (F2). In «Flujos», the chosen flow opens in an editor: add a step from «Añadir paso», drag
  nodes, draw an arrow to use one step's value in another, Supr removes one; a click opens its panel with its
  settings (the collection as a list, a record's values field by field, «Valor de» with what that step may take).
  The checklist says what would be refused before saving. «Guardar» makes your version; «⋯» has the versions, «Volver
  al de Boni», «Duplicar» and «Eliminar». «Nuevo flujo» makes one by hand, with a form, and «Ejecutar» runs it in a
  conversation. Try it on «Leer correo»: change the collection the tasks go to, save, and go back to Boni's. (#325)
- **«Probar»** (F3) runs the draft dry with the latest mail (or the form's values): readers are called, nothing is
  written, and each node says what it gave or would do («Propondría: Crear en Docencia «…»»). A run of the Registro
  is now drawn on the flow's canvas. (#326)
- **Flows on a schedule** (F4): in the trigger's panel, «Programado», every day, a day of the week or every hour, at
  a time (Madrid). Draw a daily summary at 8 without code: «Nuevo flujo», «Programado» at 08:00, a «Consultar» or
  «Calcular» step and «Avisar», «Guardar», turn it on. «Ejecutar» runs it now. The notice reaches the devices that
  have Boni open at that moment (as Boni's notices do today); the run is in the Registro either way. In a conversation you can also ask
  Boni to run one of your flows by name: it asks you to confirm and its answers come in the same turn. (#327)
- **Flows proposed by the AI** (F5): ask in the conversation for something to happen on its own («cada lunes a las
  8 dime cuántas tareas tengo»): the flow waits in the Bandeja, drawn, and «Activar» saves it as yours and turns it
  on. An assistant can propose one through the MCP (`flows_describe`, `flows_propose`); a change of one of yours
  shows what it adds and takes away. (#328)
- **Who reads and writes your data** (F6): «Mis datos» → Diagrama says under each collection who writes it and who
  reads it (your flows, and who did in the last 30 days), with filters («Leída por», «Escrita por», «Nivel»,
  «Madre») instead of «Ver como». A click opens its panel (its level, who, «Abrir», a new collection inside); drag
  from a card's right edge to another to make a relation, drop a collection on another to put it inside, «Nueva
  colección». Each collection has «Diagrama» among its layouts too: try it on Agenda. (#329)

## 2026-11-05 (twenty-ninth) — server 0.8.104 · Boni desktop 0.4.73

Needs: the server (0.8.104, to deploy: the flows live in its journal) and Boni desktop 0.4.73
(`release/boni_0.4.73_amd64.deb`, to install). Task 61, phase F1 of `docs/flujos.md`.

- **«Flujos»** in the sidebar (where «Modelos» was; «Modelos» is a tab inside, as it was). The mail reading is now a
  flow, **«Leer correo»**, kept as data in your account and versioned: a new version only when the collections
  marked for mail, the modules or the guide change. Each reading executes the stored version and says so in the
  Registro. The section lists the flows with their runs and draws the chosen one: the trigger («Nuevo correo») with
  what it binds, each step named as the models' flow names it («Lectora», «Decisora», «Rellenadora») or by its tool
  («Leer», «Crear en Docencia»), «Para cada» and «Solo si» where the step iterates or has a condition, how often it
  ran in the period and how many proposals it made; a click opens the step's settings as the plan says them. Read
  only: the editor comes with F2. (#323, task 61)

## 2026-11-05 (twenty-eighth) — server 0.8.103 · Boni desktop 0.4.72

Needs: the server (0.8.103, to deploy: the flow's numbers and the web app it serves) and Boni desktop 0.4.72
(`release/boni_0.4.72_amd64.deb`, to install). Task 59b.

- **«Modelos»**, a section of its own under «Mis datos»: the flow of models and code as a canvas, read top to
  bottom: where each thing comes in (Correo, Conversación, Calendarios externos, Asistentes), which model reads it
  (Lectora, Decisora, Rellenadora, Planificadora, Lectores, Revisora: each with its model, its calls and their cost
  of the period, its acierto and its last call), what the code decides (Calendario, Relaciones, Herramientas,
  Políticas, Guía, Aprendices), the Bandeja, you, and your data; each arrow says what flows and how many went through
  («42 correos», «12 propuestas»). A period of 7 or 30 days; «Ordenar»; a click on a model's node opens its use
  below, where what was Ajustes → Modelos now lives (Ajustes keeps a button to it). The flow is declared as data in
  the code and the CI refuses a reader, a role, a tool or a kind of run without its node (A-16), so the canvas cannot
  drift from what Boni does. From this version each reader's call says which reader it was; older calls count at
  their role's node. (#320, task 59b)

## 2026-11-05 (twenty-seventh) — server 0.8.102 · Boni desktop 0.4.71

Needs: the server (0.8.102, to deploy: it serves Boni's web app to Android and the browser) and Boni desktop 0.4.71
(`release/boni_0.4.71_amd64.deb`, to install). Task 59a, the first of «Mis datos» and «Modelos» (decided 2026-11-04:
all five of them).

- **«Mis datos»**, the sidebar's top entry, replaces «Todas las páginas»; it has two modes, **Lista** (what it was) and
  **Diagrama**, kept per device. The diagram: a card per collection with its icon, name, the eye of its level, its
  count and its own fields (a relation as «→ Target»); a dashed frame per mother around her own card and her
  daughters'; an arrow per relation, named («· varios» when it takes several; a relation with itself, an arc over
  the card). Laid out by itself, left to right, mothers kept together and unrelated parts side by side; cards can be
  dragged and **«Ordenar»** lays it out again; **«Ver como»** (Todo | La IA) fades a restricted or private
  collection and the fields of an opaque one; a click opens the collection. Computed from the schema, never drawn by
  hand (D-40). References read for it: n8n's canvas and Supabase Studio's schema visualizer. Next: 59b, the
  «Modelos» canvas with the pipeline declared as data. (#318, task 59a)

## 2026-11-04 (twenty-sixth) — server 0.8.101 · Boni desktop 0.4.70 · Boni Calendar desktop 0.8.23

Needs: the server (0.8.101, to deploy), Boni desktop 0.4.70 (`release/boni_0.4.70_amd64.deb`, to install) and
Boni Calendar desktop 0.8.23 (`release/boni-calendar-desktop_0.8.23_amd64.deb`, to install); the Android apps
from the CI (Obtainium). From what the owner saw trying the 0.8.22 and the Bandeja: tasks 57, 58 and 60.

- **A new event moved to another calendar is no longer lost.** Made, titled and moved from the default calendar to
  another at once, it was gone when Boni Calendar opened again (and once made twice): the app sends a move as a
  removal plus the row in the new calendar, and the server trashed the record before moving it. The server now
  takes one change per record of a batch, the last: a move is one change of collection, a new row is made once, in
  the calendar it went to. Server only. (#314, task 57)
- **The inbox asks «¿Es «Quedada cafe, 16:00–17:00»?».** A proposal at the same moment as an entry whose title is
  not alike names it as the one it may be, with a button «Es el mismo» before «Aceptar»: no new record, that one
  takes what the proposal adds and it lacked (a person, an end time, a note; its title and day stay), undone whole
  with «Deshacer»; of an external calendar's event, the record is made linked to it. Before, the card only said
  «Se solapa con…» and offered Aceptar or Rechazar. Boni desktop and the server. (#316, task 58)
- **External calendars (Google) are downloaded anew sooner.** At start, every ten minutes while the app is open and
  when its window comes back after five minutes away (the desktop window hides in the tray, so closing and opening
  it started nothing); «Actualizar» in a calendar's context menu, with the state of its copy; the server logs each
  download. Google's own iCal address is served from Google's cache, often hours behind: that part is not ours.
  Boni Calendar desktop and the server. (#315, task 60)

## 2026-11-04 (twenty-fifth) — Boni Calendar desktop 0.8.22

Needs: Boni Calendar desktop 0.8.22 (`release/boni-calendar-desktop_0.8.22_amd64.deb`, to install) and the
Android calendar from the CI (Obtainium). From what the owner saw trying the link of the 0.8.21.

- **A linked record keeps the external event's call and links.** «Unirse» and the «Enlaces» pills of the external
  event stay in the record's detail and on its block once linked (they were the external event's place and note).
  (#312, task 56)
- **An event made right before closing is no longer lost.** The change leaves for the server at once while the
  device keeps it (before, the keeping went first and a window closed within the second had done neither); a small
  change sent as the window closes still arrives; the desktop waits half a second before quitting. And a server on
  its way (502, 503, 504: a deploy, the proxy) or saying too many (429) keeps the device's queue until the stream is
  live again, like no connection does; before, the change was dropped with a toast easy to miss. (#312, task 56)

## 2026-11-04 (twenty-fourth) — server 0.8.100

Needs: the server only (0.8.100, to deploy). Task 43, from the 0.8.98's log while the owner tried the apps.

- **A commit no longer pays the WAL's checkpoint.** A mail kept, a step of a run or an action of the audit held the
  server a second now and then: the commit that crossed a thousand pages did SQLite's checkpoint on the NAS's disk.
  The stores open with the automatic checkpoint off and a thread of the server's own checkpoints them passively
  every few seconds; a commit that still takes long is said in the log with the WAL's size, and so is a checkpoint
  that took long. (#311, task 43)

## 2026-11-04 (twenty-third) — server 0.8.99 · Boni desktop 0.4.69

Needs: the server (0.8.99, to deploy; its first «Todas las páginas» sums the activity once more, for the last time)
and Boni desktop 0.4.69 (`release/boni_0.4.69_amd64.deb`, to install). Tasks 43 and 52.

- **«Recorrido».** In the Registro, a run opens to what it did: a diagram of its steps (red where a rule stopped
  it, dashed where it went to the inbox), each step with its verdict, its rule and what the models answered, then
  what it read, changed, proposed and decided, and the models it called; «Copiar» puts it all in the clipboard as
  text, to paste in a chat and work out a reading without sending the mail to anyone. «Recorrido» also from a turn
  of the conversation and from a proposal's page. (#309, task 52)
- **The start-up no longer sums the whole audit.** Boni's «Actividad» counted 400 days of reads on every start (1 to
  10 s on the NAS); the sum lives in the store now and grows with what comes. (#308, task 43)

## 2026-11-04 (twenty-second) — server 0.8.98

Needs: the server only (0.8.98, to deploy; its first start builds an index over the model calls, a few seconds
more once). Task 43, from the start-up minute of the 0.8.97 in the NAS log.

- **The start-up no longer scans every model call with its texts.** Boni's own records («Llamadas a modelos»,
  the uses and models they offer) and the day's spending read the last days' calls by when; with no index on when,
  that read scanned the whole table, each row carrying its prompt and answer (4.5 s held at start-up, and the
  first «Todas las páginas» 4.1 s). An index now carries what those reads take. (#307, task 43)

## 2026-11-04 (twenty-first) — server 0.8.97

Needs: the server only (0.8.97, to deploy). Task 43, from the first minutes of the 0.8.96 in the NAS log.

- **The «Registro» no longer reads every proposal to count them.** Each request of the runs counted their
  proposals by reading all of them with their arguments (370 ms held, every minute the Registro was open); the
  journal counts them in one query now. (#306, task 43)

## 2026-11-04 (twentieth) — server 0.8.96

Needs: the server only (0.8.96, to deploy). Task 43, from the NAS log before the 0.8.95.

- **One record changed no longer makes the mail reader read every collection again.** The collections a mail may
  go to are remembered by parts: a collection's due field and examples follow its own records, its fields to fill
  follow the collections they point to; a new task, or a class moved in the calendar, no longer re-reads the whole
  Agenda (2,805 records, 0.55–0.9 s on the NAS each time a mail was read). (#305, task 43)

## 2026-11-04 (nineteenth) — server 0.8.95 · Boni desktop 0.4.68 · Boni Calendar desktop 0.8.21

Needs: the server (0.8.95, to deploy; it carries the 0.8.94 too, which was not deployed), Boni desktop 0.4.68
(`release/boni_0.4.68_amd64.deb`, to install; it carries the 0.4.67 too) and Boni Calendar desktop 0.8.21
(`release/boni-calendar-desktop_0.8.21_amd64.deb`, to install). Tasks 50 and 51 (phase A), from what the owner saw with
an external calendar next to his own records of the same classes.

- **A record of yours and an external event, one item.** In Boni Calendar, an external event's detail offers
  «Enlazar» (your records near it, like titles first) and «Crear nota» (a record in a calendar of yours, made from
  it); when one of your records shares its moment and title, «¿Es «Clase IPM 8»?» with «Sí». Linked, the calendar
  paints one item: your record, in its colour, with the external calendar's colour on its right edge, at the
  external event's time, which it follows and does not let you drag; the detail's «Enlace» row names that calendar
  and «Quitar enlace» leaves two again. The column «Evento externo» is added to your collection the first time.
  (#301, task 50)
- **The inbox looks at the calendar before proposing.** A card whose event is already there says «Ya en el
  calendario: Clase IPM, 17:00–18:00»; if it is an external calendar's event, the button is «Enlazar» and the record
  is created linked to it; another thing at the same time is «Se solapa con X»; a task's suggested hour and the mini
  calendar count the external events too. (#302, task 51, phase A)
- **The relations a mail plainly names come filled.** When the collection a proposal goes to relates to another
  whose record is the sender (by name) or whose title the sender's own words carry («IPM 25-26», «FUP 1»), the
  proposal comes with that relation set, one match or none, by code; what the reader chose stays, and «Corregir»
  changes it. (#304, task 51, phases B and C)

## 2026-11-04 (eighteenth) — server 0.8.94 · Boni desktop 0.4.67 · Boni Android

Needs: the server (0.8.94, to deploy), Boni desktop 0.4.67 (`release/boni_0.4.67_amd64.deb`, to install) and Boni
Android from the CI (Obtainium: its bridge now opens links). Tasks 53 to 55, from what the owner saw trying the 0.4.66.

- **«Proponer tarea» says what came of it.** «2 propuestas en la Bandeja»; «Ya en la Bandeja» or «Ya apuntada» when
  the mail's tasks already wait or were taken; «Sin tareas para ti» when the reader found none; and «Otra vez» reads
  the mail afresh when you ask, the waiting ones giving way. Never «Nada que proponer». (#297, task 54)
- **The collection of a proposal, with Boni's searchable list.** In the card's ✎, the collection is chosen as
  everywhere in Boni: the chosen one as a chip, typing filters, the collections under Tareas, Eventos and Otras, and
  «Crear «nombre»» makes one that does not exist yet. (#298, task 53)
- **«En Gmail».** In «Ver correo» and on a card from mail, the mail opens in Gmail by its Message-ID, in the system's
  browser (the desktop, the phone) or a new tab; only for a Google mailbox. (#299, task 55)

## 2026-11-04 (seventeenth) — server 0.8.93

Needs: the server only (0.8.93, to deploy). Task 43.

- **The server no longer writes to its database on every request.** A session's «last seen» is written at most once
  a minute instead of twice per request: with the desktop asking every 350 ms and the calendar every second, each
  write was a commit on the NAS, and a slow one held the server half a second, every minute the apps were open.
  (#295, task 43)

## 2026-11-04 (sixteenth) — server 0.8.92 · Boni desktop 0.4.66 · Boni Calendar desktop 0.8.20

Needs: the server (0.8.92, to deploy), Boni desktop 0.4.66 (`release/boni_0.4.66_amd64.deb`, to install), Boni
Calendar desktop 0.8.20 (`release/boni-calendar-desktop_0.8.20_amd64.deb`, to install) and the Android calendar
from the CI (Obtainium: its bridge now opens links). Tasks 46 to 49, from what the owner saw trying the inbox with a
real thread of mail.

- **One thread of mail, one proposal.** Replies to the same thread no longer repeat what was already proposed, from
  whoever they come; a reply that changes the day or the hour takes the earlier proposal's place, and the card says
  «Antes: mié, 11 nov, 17:00». (#289, task 46)
- **A proposal is corrected in what you decide of it.** In the card's ✎, the collection's select is grouped as
  Tareas, Eventos and Otras (so «tarea o evento» is that one choice), and the day and the hours are rows of their
  own, editable; another collection keeps them. (#290, task 47)
- **«Ver correo» shows the mail's images and folds the quoted reply.** The images the mail brought come after the
  text and Gmail's «[image: …]» marks go; the earlier message a reply quotes waits behind «···». (#291, task 48)
- **Boni Calendar joins the call.** An event with a Zoom, Meet or Teams link has «Unirse» in its detail and a camera
  pill on its block from ten minutes before it starts until it ends; its links open in the system's browser. (#292,
  task 49)

## 2026-11-03 (fifteenth) — server 0.8.91

Needs: the server only (0.8.91, to deploy). Tasks 45 and 29.

- **A calendar invitation becomes its event, with its exact hours.** A mail that carries a calendar invitation
  (Google, Outlook) gives its event from the invitation itself, by code: the day, the start and the end in your
  timezone, with the place and the video-call link in the note; the card no longer asks «¿A las 09:00?» for it. An
  invitation already in one of your external calendars (the UCAM one) is not proposed again; what the mail asks of
  you besides still is. The server's log says what each reading proposed («mail 1: read <sender>: «title»
  (collection, day hours)»). Found on the way: a mail with a readable attachment (csv, xlsx, txt) stopped its
  reading since the attachments' text exists; fixed. (#287, task 45)
- **The readers answer without reasoning first, and hold to their options.** The models that read mail are asked not
  to reason before answering (DeepSeek V4.1 Flash spent the whole answer on it), the options they choose among (the
  kinds of a summary, a classification) go in their schema, and a refused answer says which rule it broke. The
  planner's evaluation with real models passes 24 of 24. The planner no longer ends a summary with a question card,
  and never sends your own tasks to a reader. (#285, #286, task 29)

## 2026-11-03 (fourteenth) — server 0.8.90

Needs: the server only (0.8.90, to deploy). Task 26, as decided (yes).

- **Each mail keeps its original.** A new mail keeps the `.eml` it came as, a file beside its attachments named by
  its subject («Actas de FUP 1.eml»), up to 2 MB; in «Ver correo» it is the last of the attachments and opens whole
  in the computer's mail app. A bigger one is not kept, and the mail says so. Mail already in stays as it was.
  (#283, task 26)

## 2026-11-03 (thirteenth) — server 0.8.89 · Boni Calendar desktop 0.8.19

Needs: the server (0.8.89, to deploy) and Boni Calendar desktop 0.8.19
(`release/boni-calendar-desktop_0.8.19_amd64.deb`, to install). Boni desktop stays 0.4.65. Task 44, and task 43.

- **A task of the whole day has its box.** In Boni Calendar, a task of the whole day shows its box in the week's
  all-day row and in the month, as one with a time; a click marks it done or not. In the month, a task with a time
  shows its box too, instead of the colour dot. (#280, task 44)
- **The Bandeja's cards no longer read the Agenda after each change.** The day around a proposal is kept up to date
  with what changes (an event moved, a new one) instead of reading the Agenda again (0.5-0.7 s on the NAS). (#281,
  task 43)

## 2026-11-03 (twelfth) — server 0.8.88

Needs: the server only (0.8.88, to deploy). Task 43: the three holds the log of 0.8.86 named.

- **Boni's own records open without stopping the server.** «Actividad de Boni» counted thirty days of reads each
  time it was made, and it was made again whenever anything was read: up to 8 s on the NAS with everything else
  waiting. Now the count is kept and only what was recorded since is added. (#279)
- **Checking the mail no longer reads your collections each time.** The collections a mail may propose into (their
  latest titles, the field a due day goes to, their lists) were worked out on every check, reading all their
  records; now they are kept while none of their records changes. (#279)
- **The Bandeja's cards show each event of the day once.** The day around a proposal read the Agenda once per area
  of a split calendar, and showed each event once per area; the events of its daughter collections were missing.
  Now each collection is read once, each record shown once, and the result kept while nothing changes. (#279)

## 2026-11-03 (eleventh) — server 0.8.87

Needs: the server only (0.8.87, to deploy). Task 43: the three holds the log of 0.8.85 and 0.8.86 named.

- **Editing the Agenda no longer reads it all again.** Each edit of an event or a task made the calendars read the
  Agenda's 2,805 records again to split them by area (about half a second on the NAS). Now an edit that keeps the
  values the calendars split by among the others' (a title, a time, a place) reads nothing (0.2 ms instead of 30 to
  56 on the laptop); a new area, the last event of one gone, or an area renamed still read them. And a record's
  collection branch is worked out once per schema, not once per record (the first read: 160 → 112 ms). (#278)
- **An assistant's query no longer stops the server.** A query through the MCP read, for each of its notes, the note
  it points to (each task its project): 2,805 reads for one query, 1.9 s on the NAS. Now each is read once in the
  call (with 2,800 tasks: 260-300 ms → 40-66 ms on the laptop). (#278)

## 2026-11-03 (tenth) — server 0.8.86 · Boni desktop 0.4.65

Needs: the server (0.8.86, to deploy) and Boni desktop 0.4.65 (`release/boni_0.4.65_amd64.deb`, to install). Boni
Calendar desktop stays 0.8.18. Task 30 (mail M3), and task 43 going on.

- **A mail opens in a window of its own.** In the conversation, the ↗ («Abrir») of a mail of a summary opens it in
  its own window, the one Boni Calendar's notes use, which stays while you work elsewhere; in the browser and on the
  phone, in the side panel as before. (#276, task 30)
- **«Proponer tarea» on each mail.** Next to the ↗, a mail's line proposes its tasks: the mail is read now as a new
  one is, and what it asks goes to the Bandeja; a toast says how many, or that there was nothing to propose. (#276,
  task 30)
- **The log says who asked for what held the server.** Its line names the function in each of Boni's files on the
  way out («store.ts readType ← calendarStore.ts expandNode»), not three of the store's own. (#275, task 43)

## 2026-11-03 (ninth) — server 0.8.85

Needs: the server only (0.8.85, to deploy). Task 43 again, from the log of 0.8.83's last hour.

- **«Todas las páginas» no longer stops the server for ten seconds.** Its storage figures measured every text
  whole (the models' prompts, each change's values): 9.6 s on the NAS, with nothing else answered meanwhile. Now
  they are taken from each row's header, in bytes (34 ms on the laptop with a 300 MB store, where it took 150 to
  230 ms reading them). (#273, task 43)
- **The money no longer holds the server every minute.** To tell the devices listening when the money changed, the
  server read every movement and debt each minute: with 8,000 movements, 0.1 to 0.2 s on the laptop, and up to 0.7 s
  on the NAS in its log. Now the store counts them and says their last change without reading them (1 to 3 ms).
  (#274, task 43)
- **The watchdog of 0.8.84 starts for sure.** When the server was busy as it started, the thread that finds out
  what holds it could end before it began to watch; the log then never said what held the server. (#273, task 43)

## 2026-11-03 (eighth) — server 0.8.84

Needs: the server only (0.8.84, to deploy). Task 43, from what the log said before 0.8.83 went out.

- **Listing the collections no longer holds the server.** To count Boni's own collections (its calls to models, its
  activity, its runs), each list of the collections made all their rows, and made them again every 10 s: with
  the owner's volume about 0.2 s on the laptop, around 0.6 s on the NAS, where the log said only «nothing named». Now
  they are counted without being made (1 ms), and kept while nothing new is recorded. (#272, task 43)
- **The log says what held the server.** When something holds it over half a second, the minute's line names the
  functions that held it longest; the watchdog that finds out profiles only while the server is held (about 20 MB
  of memory, nothing else while it runs freely). (#272, task 43)

## 2026-11-03 (seventh) — server 0.8.83 · Boni desktop 0.4.64 · Boni Calendar desktop 0.8.18

Needs: the server (0.8.83, to deploy: a collection's columns and its name change through it), Boni desktop 0.4.64
(`release/boni_0.4.64_amd64.deb`) and Boni Calendar desktop 0.8.18
(`release/boni-calendar-desktop_0.8.18_amd64.deb`), to install. The batch of the owner's list of the afternoon (tasks 38
to 42), with Notion as the reference.

- **Ctrl+click chooses in Boni Calendar.** With an event chosen, Ctrl+click on another adds it to the selection (or
  takes it out); it no longer tries to open it in Boni. (#267, task 38)
- **Menus open where the pointer is again.** A row's menu, a property's options and every small box open at the
  pointer or under their button, not a hand's width away. (#266, task 39)
- **A collection's columns, as Notion's.** A click on a column's name, or the right button on it, opens its menu: its
  name written in place, its kind, a list's values, «Ocultar», «Borrar columna» with Undo; «+» at the end of the
  head adds one. (#268, task 40)
- **The right button, everywhere.** On a page, a collection or a note of the sidebar, on a table's row and on a card
  of the board, the gallery or the list, it opens the same menu as its «…», where the pointer is. «Cambiar nombre»
  renames in place pages, notes and now collections too. (#269, task 42)
- **«Opciones» gives options.** A short list, as Notion's «⋯»: Propiedades, Filtrar, Ordenar, and Agrupar, Fecha or
  Columnas de sistema by layout, each saying what it is now and opening its panel; the collection's notes in the
  sidebar too. (#270, task 41)

## 2026-11-03 (sixth) — server 0.8.82 · Boni desktop 0.4.63

Needs: the server (0.8.82, to deploy) and Boni desktop 0.4.63 (`release/boni_0.4.63_amd64.deb`, to install). Boni
Calendar desktop stays 0.8.17. The batch chosen: tasks 36, 37 and 23.

- **A new page keeps the window.** After logging in or a reconnection, the pages asked before a new page existed no
  longer take the window from it while its name is typed, nor the page from the sidebar. (#262, task 36)
- **The conversation reads mail with the owner's guide.** «Resume mis correos», «Ponme al día» or «¿Quién me ha escrito
  de la secretaría?»: the AI that reads the mail gets his guide (Ajustes › Correo: his instructions and the examples
  from his decisions), as the background reading does, and tells first what it says matters. (#264, task 23)
- **Measuring a guide never leaves new mail unread.** The reviewer's readings of mail already decided count in an
  allowance of their own (45 a day) and in the day's total, never in the mail's 150 nor in a sender's 20. (#263,
  task 37; P13 in `docs/nucleo.md`)

## 2026-11-03 (fifth) — server 0.8.81

Needs: the server only (0.8.81). Deployed at once at the owner's word, with his code.

- **The calendar's reading, cut again.** Read on the NAS after 0.8.79: a read of the calendars costs about 475 ms
  there, and every write anywhere in Boni (a mail, a page) made the calendar read them again. Now only a change of
  the schema or of the records they read (the Agenda's, the areas') does, and a split collection's records are
  listed once per read instead of once per node. The minute's line in the log also names a big JSON answer, a mail
  kept and the money's check when they hold the server. (#260, task 35)

## 2026-11-03 (fourth) — server 0.8.80

Needs: the server only (0.8.80). Deployed at once, out of the batch: mail was being lost.

- **Mail with attachments is kept again, and what was lost comes back.** Since 0.8.70 the attachments went to the
  first collection holding files, a restricted one without folders, and every mail with attachments failed to be
  kept and was lost (the log said `no field "f_folder"`). Now they go to «Archivos» (the collection with files and
  folders); the mail's «Archivos» field is remade toward it; the mail since 2026-11-01 that is not in yet is
  brought in once, by its Message-ID; and a mail that cannot be kept with its files comes in without them, saying
  so, never stopping the others. (#259, task 34)

## 2026-11-03 (third) — server 0.8.79 · Boni desktop 0.4.62 · Boni Calendar desktop 0.8.17

Needs: the server (0.8.79, to deploy: it carries the fixes of the slowness) and Boni Calendar desktop 0.8.17
(`release/boni-calendar-desktop_0.8.17_amd64.deb`, to install). Boni desktop stays 0.4.62.

- **The slowness, measured and cut** (task 35). Two causes, measured with data shaped like the owner's (2,805 agenda
  records split by area, 6,000 runs) on the laptop; the NAS is about three times slower:
  - Since the Agenda was split by area (the night of 2026-11-02), the server read every agenda record again every
    second (the calendar's poll) and on every request of the calendar: 68 ms a poll, 220 ms a `GET /api/changes`
    with nothing new. Now it reads them once per change of the data: 0 ms and 1 ms; a request no longer waits
    behind it (266 ms → 6 ms at worst). (#258)
  - Since 0.8.77 (task 13), the mail reviewer looked on its own on every check of the mailbox whenever a rule found
    by code measured no better: forty readings each time. They spent the day's reading budget of the mail (150), so
    new mail stopped being read for the rest of the day, and they filled the journal with runs. Now it looks on its
    own once a day at most, and a candidate that measured no better waits a week. (#255)
  - Boni's «Ejecuciones» (the Registro) builds 6,000 runs in 109 ms instead of 716 ms. (#258)
  - The server says what is slow once a minute in its log (requests over a second by route, the calendar's poll,
    the event loop held), and `cli.ts diagnose <name>` measures with the account's own data, changing nothing.
    (#258)
- **Boni Calendar: out goes the colour by a field.** «Color del calendario» is the swatches row again, and a split
  definition has «Calendarios por área» with a row of swatches per calendar; «Separar por» is the only way to split
  (decided: only «Separar por» splits, and the colours are picked from the swatches). What stays: the select and the
  swatches say «Guardando…» while the server sends the calendar back. (#256; tasks 24 and 32 undone)

## 2026-11-03 (second) — server 0.8.78 · Boni desktop 0.4.62 · Boni Calendar desktop 0.8.16

Needs: the server (0.8.78, to deploy), Boni desktop 0.4.62 (`release/boni_0.4.62_amd64.deb`, to install), Boni
Calendar desktop 0.8.16 (`release/boni-calendar-desktop_0.8.16_amd64.deb`, to install). What the owner saw trying the
night's release, as two tasks.

- **Boni Calendar: the colour is one control.** «Color del calendario» is now a select: «Uno» (the calendar's
  swatches), «Por calendario» (a split one: each calendar inside keeps its own) or «Por tipo», «Por área»… (a row
  of swatches per value). «Separar por» stays apart: it is what makes calendars in the sidebar. While the server
  sends the calendar back after a change, the selects wait and say «Guardando…». (#252, task 32)
- **Boni, Ajustes › Decisiones** waits for the server without saying «Sin decisiones», and the server logs a slow
  decisions view. (#251, task 31)
- **The wait always shows.** In Boni and in Boni Calendar, a thin line slides along the top edge of the window while
  anything is in flight (a request, the connection, the calendar coming), after 250 ms; the sections of Settings
  keep their room with a pulsing placeholder while they load. The rule, with what Apple, Material and Nielsen
  Norman Group say, is in `docs/design-guide.md` «Waiting». (#254, task 33)

## 2026-11-03 (night) — server 0.8.77 · Boni desktop 0.4.61 · Boni Calendar desktop 0.8.15

Needs: the server (0.8.77, to deploy), Boni desktop 0.4.61 (`release/boni_0.4.61_amd64.deb`, to install),
Boni Calendar desktop 0.8.15 (`release/boni-calendar-desktop_0.8.15_amd64.deb`, to install; it replaces the 0.8.14
that was never installed). The batch chosen: tasks 13, 25, 24 and 28, one PR per task.

- **Boni Calendar: «Colorear por».** In the properties of a definition (Agenda's gear, or any calendar inside it:
  «Ajustes de Agenda»), under «Separar por»: a list or a relation of the collection, or «Por calendario». Every
  event takes the colour of its value without splitting the calendar; «Colores por tipo» lists each value with a row
  of swatches. (#248, task 24)
- **Boni: what enters rises into place**, as the conversation does since the last release: a page, a record or a
  table opened in the main area, the inbox's cards (one after another), a dialog, the Settings pane when its tab
  changes, the phone's screens; menus grow from their button. The system's «reduce motion» turns it all off. (#249,
  task 28)
- **CI.** Boni Calendar's desktop app with its note peek now runs in CI on a virtual screen, as Boni's does; its
  suite passes again. (#247, task 25)

- **Decisions.** The mail reviewer learns by code too: a sender always rejected, or always moved to the same
  collection, becomes a rule it proposes (measured as before), at most one suggestion a day it was not asked for.
  Each suggestion is a decision («Revisora» in Ajustes › Decisiones, judged by the answer). A suggestion is answered
  with «Descartar», «Cambiarlo…» (it goes, in words, to the end of «Tus indicaciones» to rewrite and save) or «Añadir
  a la guía». Ajustes › Decisiones starts with «Aprender»: off, nothing is suggested unasked. (task 13, F4)

## 2026-11-03 — server 0.8.76 · Boni desktop 0.4.60 · Boni Calendar desktop 0.8.14

Needs: the server (0.8.76, deployed), Boni desktop 0.4.60 (installed), Boni Calendar desktop 0.8.14 (to install).

- **Conversation.** «Resume mis correos» answers with a sentence, one list in sections («Te piden algo», «Para saber»,
  «Avisos y publicidad») and a short question at the end; one model call reads every mail (`summarize_each`,
  `label_each`), so «agrupa por tipo en una gráfica» no longer stops on the request's limits, and those limits are
  said as such. Dates read as dates; subjects keep no HTML entities. The ↗ after a line opens the mail in the side
  panel («Agrandar» for its page). The question card's options are real buttons; «No, gracias» no longer repeats the
  answer. Nothing is marked in amber any more. What enters the conversation rises into place; «reduce motion» stops
  it. (#235, #236, #237, #238)
- **Boni desktop.** Ctrl+= / Ctrl+- / Ctrl+0 and Ajustes › Apariencia › «Tamaño» change the size of everything, kept
  per computer. (#236)
- **Boni Calendar.** The sidebar's first group is «Calendarios», with «+ Añadir calendario» (every collection with a
  day is a candidate) and «Quitar calendario» in a calendar's properties. A calendar can be **split by a field**
  («Separar por»): a folded group with one calendar per value, each with its colour, «Sin …» while some record has
  no value; a value can be split again, as deep as wanted; the group row has its own gear and eye; under a finger
  the row buttons are always visible and bigger. The owner's Agenda is one definition split by «area» (`split-check` /
  `split --apply` / `--undo`). (#239, #240, #241, #242, #243, #244)
- **Server.** `GET /api/data/types` sends each type's `key`; `/api/collections/{candidates,add,remove,split,color}`.

## Before 2026-11-03

See the Boni note «Boni: registro y relevos anteriores» (relevos) and the pull requests.
