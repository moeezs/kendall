<p align="center">
  <img src=".github/readme/banner.png" alt="You drop it. Kendall files it. A smiling filing cabinet surrounded by loose papers." width="100%">
</p>

<p align="center">
  A free Mac app that reads each file, puts it in the right folder, and finds it again when you ask.<br>
  Bring your own API key, or run it locally.
</p>

<p align="center">
  <a href="https://github.com/moeezs/kendall/releases"><img src=".github/readme/download.png" alt="Download for Mac" height="58"></a>
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#your-ai-your-files">Privacy</a> ·
  <a href="#build-it-yourself">Build it yourself</a> ·
  <a href="LICENSE">MIT license</a>
</p>

<br>

## Drop it in

Drag a file into the Inbox. Kendall reads it and moves it to one of your folders. If it isn't sure, it asks you. Every move can be undone, and nothing gets overwritten.

<img src=".github/readme/inbox.png" alt="The Inbox, with an area to drag files into, one file waiting for a folder to be chosen, and a list of files filed today, each with an Undo button." width="100%">

<br>

## Ask about it later

Ask a question and get an answer from your own files, with the file, page and passage it came from.

<img src=".github/readme/ask.png" alt="The Ask screen, answering when an assignment is due and how much a hydro bill is, with the two files the answer came from." width="100%">

<br>

## Write from it

Group files into a project and say what you need. Kendall writes a draft from them, changes it when you ask, and exports it to Word or PDF.

<img src=".github/readme/project.png" alt="A project called Q4 report, with two files and a finished draft that can be exported to Word or PDF." width="100%">

<br>

## Text it from your phone

Connect a Telegram bot of your own in **Settings**. Kendall walks you through it, and you can turn it off and on whenever you like.

| Say or send                       | What you get                                 |
| --------------------------------- | -------------------------------------------- |
| "When does my lease end?"         | An answer, with a button to get the file      |
| "Send me my lease"                | The file, or a choice if a few fit           |
| "Write a short essay about bees"  | A new document, in Word and PDF              |
| "Make it shorter"                 | The changed document, with the old one kept  |
| A file or photo                   | Kendall files it on your Mac                 |

It only answers you, and works while your Mac is awake and Kendall is running. You can close the window: Kendall stays in the menu bar.

<br>

## Install

You need a Mac with Apple silicon and macOS 13.3 or later.

1. **Drag it in.** Download `Kendall-macos-arm64.dmg` from the [Releases page](https://github.com/moeezs/kendall/releases), open it, and drag Kendall into Applications.
2. **Open it once.** Open Kendall from Applications. macOS says it can't check it, because it isn't registered with Apple. Click **Done**.
3. **Let it through.** Go to **System Settings > Privacy & Security**, scroll down and click **Open Anyway**, then confirm with your Mac password.

You do this once for each version. The Open Anyway button stays for about an hour after step 2.

Kendall then helps you choose your folders and your AI, and lets you try it with one file.

## Your AI, your files

Your files, search index and chats are stored on your Mac either way. What changes is where the AI runs.

|                          | Your own API key                                  | On your Mac                           |
| ------------------------ | ------------------------------------------------- | ------------------------------------- |
| **Runs with**            | [Groq](https://console.groq.com/keys)             | [Ollama](https://ollama.com/download) |
| **What leaves your Mac** | File names and excerpts. Drafts send longer ones. | No file text is sent to an AI service |
| **Speed**                | Fast, even on an older Mac                        | Depends on your Mac's memory          |
| **Cost**                 | Your provider's limits and prices apply           | Free                                  |

You can switch at any time in Settings, and use a different model for filing, asking and writing. If the AI can't be reached, new files wait and Kendall tries again.

<details>
<summary><b>Good to know</b></summary>
<br>

- **Files it can read:** PDF, Word (`.docx`), plain text, Markdown, PNG and JPEG.
- **Where files go:** everything lives in `~/Desktop/kendall`, or wherever you choose. You can also save files straight to its `Dump` folder.
- **Dragged files are copied,** so the original stays where it was.
- **Files that fit no folder** go to `Misc`. Add folders from the Files screen.
- **PDF export** supports Latin text only. Use Word for other scripts.
- **Deleting a project** moves its folder to the Trash. The files you added to it stay where they are.
- **Telegram:** messages and files you send or get there pass through Telegram. A bot can receive files up to 20 MB and send up to 50 MB.

</details>

## Build it yourself

You need Node.js, [pnpm](https://pnpm.io/installation), Rust and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for macOS.

```bash
git clone https://github.com/moeezs/kendall.git
cd kendall
pnpm install
pnpm tauri dev
```

| Command               | What it does                                  |
| --------------------- | --------------------------------------------- |
| `pnpm tauri build`    | Builds the app and its installer              |
| `pnpm test`           | Runs the app's tests                          |
| `pnpm landing`        | Previews the landing page at `localhost:1430` |

<details>
<summary><b>How it's made</b></summary>
<br>

| Part          | Built with                                                  |
| ------------- | ----------------------------------------------------------- |
| App           | [Tauri 2](https://tauri.app), Rust, React 19 and TypeScript |
| Look          | Tailwind CSS 4                                              |
| Storage       | SQLite, on your Mac                                         |
| Search        | By meaning (`all-MiniLM-L6-v2`) and exact words, on your Mac |
| Reading files | PDF.js, Mammoth and Tesseract.js                            |
| Exports       | jsPDF and docx                                              |

- `src/screens` has one file or folder per screen, and `src/services` has the filing, search, writing and Telegram bot.
- `src-tauri` moves files safely, and `landing` is the website.
- Adding an AI provider takes one file in `src/services/llm/providers` and one line in `registry.ts`.

</details>

## License

[MIT](LICENSE)
