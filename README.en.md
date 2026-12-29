[Español](README.md) · **English**

# <img src="src-tauri/icons/icon.png" width="40" alt=""> Pulso

Manage tasks, deadlines and payments on Windows. Your data stays on your computer, and you can work offline. The assistant is optional.

**[Watch the walkthrough · 54s](https://youtu.be/9SKa1s1etp8)** · [Try the demo](#try-the-demo) · [Build](#build-for-windows) · [Architecture](#architecture) · [Tests](docs/VERIFICACION.md)

[![Watch the walkthrough on YouTube. Home shows the Casa Norte delivery in two days and a shortcut to resume the catalog checklist.](docs/portfolio/inicio.webp)](https://youtu.be/9SKa1s1etp8)

*Silent walkthrough with English captions, a Spanish interface, fictional data and simulated AI.* [Transcript and screenshots](docs/portfolio/tour.md)

## From catalog to payment

Casa Norte needs the catalog in two days. Press `Ctrl + K` to add the delivery to the project checklist. Move the task to **Entrega**, set a reminder and return to the original text from **Agenda**.

[![The delivery section groups a note about the PDF, a link check and the task to send the catalog](docs/portfolio/lista.webp)](docs/portfolio/lista.webp)

The client still owes ARS 25,000. When the payment arrives, record the April installment using the actual payment date in May. The project summary now shows ARS 75,000 collected and a zero balance.

[![Casa Norte’s financial summary shows the full budget collected in Argentine pesos](docs/portfolio/saldo.webp)](docs/portfolio/saldo.webp)

Need to follow up? From the checklist, ask Pulso to add a task to confirm receipt. The [simulated proposal](docs/portfolio/asistente.webp) shows the target checklist and waits for your approval.

[Watch the Pulso trailer · 53s](https://youtu.be/9n0zLN4Gx30) · English titles and instrumental music

## Architecture

[React 19 and TypeScript](src/App.tsx) handle the interface. On desktop, [Tauri 2 and Rust](src-tauri/src/main.rs) connect windows and shortcuts to SQLite. The web demo uses Vite, browser storage and a Rust helper for finance. The [architecture guide](docs/ARQUITECTURA.md) follows an edit from keystroke to disk.

<details>
<summary>How does the calendar find a task after it moves?</summary>

The [editor](src/Editor.tsx) treats tasks and paragraphs as [blocks with stable IDs](src/checklistContent.ts). A task keeps its ID when moved to another section, so a reminder can still point to the same block.

The [checklist test](scripts/verificar_checklists_configurables.mjs) sets a reminder, moves the task and returns from the calendar. It also covers completion, reopening and undo.

</details>

<details>
<summary>What keeps a payment retry from recording a second income entry?</summary>

[The client](src/financeStorage.ts) sends a request ID. [Rust](src-tauri/src/finance/mod.rs) checks `finance_requests` inside the transaction and stores amounts in integer cents. Retrying the same request preserves the original payment and distribution.

In the [finance tests](src-tauri/src/finance/tests.rs), `delayed_receipt_recovers_outstanding_expenses_then_splits_profit_once` checks that a late payment reimburses advances and distributes the remaining profit once.

</details>

<details>
<summary>How can an older backup be restored without stale writes overwriting changes?</summary>

The editor batches writes. [SQLite storage](src-tauri/src/storage.rs) checks the workspace revision on save. [Restoring a backup](src-tauri/src/backup.rs) migrates the working copy and changes the workspace generation to prevent pending writes from overwriting the restored data.

In [backup tests](src-tauri/src/backup.rs), `old_copy_is_previewed_without_writes_and_only_its_restored_copy_is_upgraded` checks that the original is untouched. In [tool tests](src-tauri/src/pulso_tools/tests.rs), `stale_workspace_and_restored_identity_do_not_overwrite_user_changes` checks rejection of stale edits.

</details>

<details>
<summary>When does a suggested task become part of the checklist?</summary>

The [assistant](src-tauri/src/pulso) uses [tools](src-tauri/src/pulso_tools) according to [enabled permissions](src-tauri/src/pulso_tools/availability.rs). The [preview](src-tauri/src/pulso_tools/preview.rs) identifies the change and its target. You can discard the proposal or [confirm it](src-tauri/src/pulso_tools.rs). The [local activity record](src-tauri/src/pulso_tools/review.rs) summarizes the operation.

The [proposal test](src-tauri/src/pulso_tools/tests.rs) `a_proposal_does_not_change_the_document_and_a_retry_preserves_order_and_ids` checks that the preview leaves the document untouched and a retry preserves order and IDs.

</details>

The [product model](BRIEF.md), [design and motion guidelines](DESIGN.md) and [local test guide](docs/VERIFICACION.md) are in Spanish.

## Try the demo

**Start in a browser.** The demo uses fictional data and simulates the assistant, dictation and agent activity. You can explore it without external accounts or installing Pulso. To repeat the [catalog tour](docs/portfolio/tour.md), prepare a sample project. The initial examples may differ. The first build downloads any missing dependencies.

On Windows x64, install Git, Node.js 22.20 or later with npm, stable Rust with Cargo for MSVC, C++ Build Tools and the Windows SDK. The desktop app uses WebView2. The [automated walkthroughs](docs/VERIFICACION.md) use Microsoft Edge and PowerShell 7.

Copy the repository URL from **Code → HTTPS** and run these commands in PowerShell. If you already have a clone, start at `npm.cmd ci` in its root.

```powershell
$source = Read-Host 'Repository URL or path'
git clone -- $source Pulso
Set-Location -LiteralPath .\Pulso
npm.cmd ci
npm.cmd run dev:pulso
```

1. Open the [sample workspace](http://127.0.0.1:5174/). Press `Ctrl + K`, find a checklist and open it. The first finance query builds a Rust helper and may take several minutes.
2. To try the first launch, open the [welcome screen](http://127.0.0.1:5174/?perfil-nuevo) in a fresh private session. Add a task, finish onboarding and reload. Your task should still be there. The parameter preserves existing workspaces.
3. Press `Ctrl + C` to stop the server. The browser keeps documents per origin and the demo stores finance data in a temporary SQLite database. Close all private windows before starting another session. Use fictional data only.

If the port is busy or finance fails to load, see [demo troubleshooting](docs/VERIFICACION.md#diagnostico-demo).

## Exploring Pulso

<details>
<summary>Onboarding, projects, checklists, calendar, assistant and finance</summary>

In a new workspace, the [welcome screen](docs/publicacion/CIERRE-2.1.md) lets you choose tools, save a first task or restore a backup. Skip it or revisit it from **Perfil → Personalización → Revisar bienvenida**. If interrupted, Pulso keeps the current step and draft on the device.

In an empty workspace, [Proyectos and Checklists](docs/publicacion/CIERRE-2.2.md) offer a first action. Choose **Anotar una tarea** and assign a project later. In **Agenda**, select **Ver todo** followed by the month to clear the type filter and keep the date. Local reminders stay available if a due date lookup needs a retry.

You can work offline without a ChatGPT account. Use the search icon or `Ctrl + K` to search by text and open the original record. **Anotar rápido** saves notes to a checklist, sets reminders or records transactions if finance is enabled. [See the workflow without AI](docs/publicacion/CIERRE-2.4.md).

Use **Perfil → Personalización** to change tools. From [Home without the assistant](docs/publicacion/demo-listas-inicio.png) or `Ctrl + K`, add a task. Pulso creates **Bandeja de entrada** if you have no lists yet. **Agenda** combines appointments and due dates.

1. **Open a project.** A [thesis](docs/publicacion/demo-proyecto-tesis.png) shows lists, dates, progress and the next task. A [commercial project](docs/publicacion/demo-proyecto-comercial.png) can include clients, domains and a budget. **Opciones del proyecto** lets you duplicate or archive it.
2. **Edit a checklist.** Mix tasks and paragraphs, reorder with the mouse or keyboard and use **Concentración** to keep progress visible. You have five seconds to recover a deleted block. [Search the content](docs/publicacion/demo-listas-busqueda.png), link a reminder or [duplicate a list](docs/publicacion/demo-listas-copia.png) with unchecked tasks and no reminders.
3. **Ask Pulso.** With the assistant enabled, press `Alt + P` in the editor or find **Consultar a Pulso** in `Ctrl + K`. Review [message references](docs/publicacion/demo-asistente-referencias.png) before sending. If you hid a section, [enable it again or remove the reference](docs/publicacion/demo-asistente-borrador.png) while keeping your draft. Dictation has a separate profile setting.
4. **Plan your day.** In [Calendario](docs/publicacion/demo-agenda-lista.png), add an appointment with a time and duration, an all-day reminder or a [recurring meeting](docs/publicacion/demo-agenda-serie.png). In month view, [select a date with the arrow keys](docs/publicacion/CIERRE-2.5.md#agenda-con-teclado) and press Enter. Deliveries, installments, domains and subscriptions also appear here. You can update a domain date without recording an expense. Recording a payment updates the transaction and its due item together.

![Asking Pulso about a checklist from the editor](docs/checklist.png)

**Finanzas** opens in **Personal** for empty accounts. **Empresa** also works [without partners](docs/publicacion/demo-finanzas-gestion.png). Record who advanced each expense. Income repays the oldest advances first. The remainder stays in the workspace until you set a rule for future income. [Existing accounts](docs/publicacion/CIERRE-1.8.md) keep reconciliations, participants and distributions.

</details>

## Build for Windows

After `npm.cmd ci`, choose a command in the repository root. **The Pulso Pruebas desktop app can connect to real services.** Start with the web demo to reproduce bugs with simulated data. Check [profiles and models](docs/INTEGRACIONES.md#perfiles-y-copias) before opening a native window.

| Command | Result |
| --- | --- |
| `npm.cmd run desktop` | Opens the desktop development app with live reload. |
| `npm.cmd run desktop:pulso` | Opens Pulso Pruebas with its own profile and sample data. |
| `npm.cmd run desktop:build` | Builds `src-tauri/target/release/pulso.exe`. |
| `npm.cmd run desktop:installer` | Builds the NSIS installer in `src-tauri/target/release/bundle/nsis/`. |
| `npm.cmd run installer:pulso` | Builds a separate Pulso Pruebas installer. |
| `npm.cmd run installer:pulso -- --sin-ejemplos` | Builds the first-run test installer in `src-tauri/target-pulso-demo/sin-ejemplos/release/bundle/nsis/`. |

Building an installer writes a file to disk. To check native windows and persistence without running the installer, use the [isolated desktop walkthrough](docs/VERIFICACION.md#windows). Paths assume the default build directory. Check the [Windows installer notices](docs/RECURSOS.md#avisos-del-instalador-de-windows-x64) before distribution.

Both **Pulso Pruebas** variants share the same test installation and profile. Updates keep existing data. Use a Windows account that has never opened Pulso Pruebas to test first launch. The variant without examples starts with assistance off, omits the local Google client and uses its own speech model directory.

### Data and optional features

The editor, calendar and finance work without signing in. The installed app stores the workspace in `%LOCALAPPDATA%\ar.deltanube.personalworkspace\workspace.sqlite3`. From the profile you can configure backups, restore the workspace and import a [sample spreadsheet](public/ejemplo-carga-inicial.xlsx).

In [Ajustes → Integraciones](docs/publicacion/CIERRE-2.3.md), review availability, permissions and data sharing. All integrations can stay off.

- **Assistant.** Enable it and sign in separately. The connected service processes prompts and attachments. Review proposed actions before confirming them.
- **Local dictation.** Off by default in a new profile. The native transcription engine and Parakeet model are distributed separately.
- **Google.** Gmail, Calendar and Drive require your own desktop OAuth client. Without it, the app builds with these connections disabled.
- **Agents.** Home shows activity and quotas for Codex and Antigravity when local sources are available.

The [integration guide](docs/INTEGRACIONES.md) explains the build setup and the data each feature uses.

## Contributing

Read the [contribution guide](CONTRIBUTING.md) and [roadmap](docs/HOJA-DE-RUTA.md). To report privacy or permission issues, follow the [security policy](SECURITY.md).

## License

Pulso’s own code and [five navigation icons](src/icons/SOURCE.md) use the [MIT license](LICENSE). Integrations use Lucide icons alongside service names.

The [asset and dependency inventory](docs/RECURSOS.md) covers sound, images, typography and optional components.
