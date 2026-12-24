# Kendall

A local-first personal AI OS. Drop files into a folder and they get automatically sorted. Ask questions across all your documents. Build projects and generate polished docs from your research.

Built with Tauri, React, TypeScript, and Rust. Runs entirely on macOS.

---

## Table of Contents

- [Video Demos](#video-demos)
- [Features](#features)
- [How It Works](#how-it-works)
- [Setup](#setup)
  - [Desktop App](#desktop-app)
- [Auto-Sort (Dump Folder)](#auto-sort-dump-folder)
- [Files](#files)
- [Ask](#ask)
- [Projects](#projects)
- [Telegram Bot](#telegram-bot)
- [Settings](#settings)
- [Supported File Types](#supported-file-types)
- [Tech Stack](#tech-stack)

---

## Video Demos

### Telegram Bot — Generate a PDF via chat

Creates a new project via the Telegram bot and asks it to generate a PDF of an essay about the Dune movie.

<video src="https://media.githubusercontent.com/media/moeezs/kendall/main/demos/kendall-bot-demo.MP4" controls width="100%"></video>

### Desktop App — Auto-sort files and query the chat

Sorts files into the right folders automatically, then asks in the chat when an assignment is due.

<video src="https://media.githubusercontent.com/media/moeezs/kendall/main/demos/kendall-app-demo.mp4" controls width="100%"></video>

---

## Features

| Feature               | Description                                                                                                                  |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| **Auto-Sort**         | Drop files into `~/Desktop/kendall/Dump`. They are read, understood, and moved to the right folder automatically.            |
| **Undo**              | Every move is listed in the Inbox and can be undone. Kendall asks you when it is unsure.                                     |
| **Ask**               | Ask questions about your files. Each answer shows the file, page and passage it came from.                                   |
| **Projects**          | Group files into projects. Generate full documents (reports, proposals, summaries) from linked files. Export as PDF or DOCX. |
| **Local or Cloud AI** | Bring your own Groq API key, or run a model on your Mac with Ollama.                                                         |
| **Local Storage**     | Files, index and chats are stored on your Mac. With Groq, file names and excerpts are sent to it. With Ollama, they are not. |

---

## How It Works

```
~/Desktop/kendall/
├── Dump/                  ← Drop files here for auto-sorting
├── Work/
├── Finance/
├── Research/
├── Misc/
└── [your custom folders]
```

1. **Files land in `Dump/`** → Kendall reads the text and asks your AI which folder fits → the file is moved, or Kendall asks you if it is unsure.
2. **Every filed document** is split into passages, stored in a local SQLite database with their embeddings.
3. **Ask** finds the passages closest to your question and gives them to the AI to answer from.
4. **Projects** group files and write documents from them.

---

## Download

### Latest Release

Download `Kendall-macos-arm64.dmg` from the [Releases page](https://github.com/moeezs/kendall/releases). It needs a Mac with Apple silicon and macOS 13.3 or later.

1. Open the downloaded file and drag **Kendall** into **Applications**.
2. Open Kendall from Applications. macOS says it can't check the app, because Kendall isn't registered with Apple. Click **Done**.
3. Open **System Settings > Privacy & Security**, scroll down and click **Open Anyway**, then confirm with your Mac password. The button stays for about an hour after step 2.

You do this once for each version.

On first launch, the **onboarding wizard** will guide you through:

1. **Choosing your Kendall home directory** (default: `~/Desktop/kendall`)
2. **Setting up AI**: a [Groq](https://console.groq.com/keys) API key, or [Ollama](https://ollama.com/download) with a downloaded model
3. **Trying it with one file**

### Build from Source

**Prerequisites:** Node.js, Rust, and the [Tauri v2 prerequisites](https://tauri.app/start/prerequisites/) for macOS.

```bash
# Clone and install
git clone https://github.com/moeezs/kendall.git
cd kendall
npm install

# Run in development
npm run tauri dev

# Build for production
npm run tauri build
```

The landing page is a separate small site in `landing/`:

```bash
npm run landing        # preview at http://localhost:1430
npm run landing:build  # builds landing/dist
```

> **Note:** The `.env` file is no longer required — all settings are configured in the app.

---

## Auto-Sort (Dump Folder)

Drag files into the **Inbox**, or save them to `~/Desktop/kendall/Dump/`. Dragged files are copied, so the original stays where it was.

1. Kendall waits for the file to finish copying, then reads its text.
2. Your AI picks one of your folders.
3. The file is moved and listed under **Filed today**, where you can undo it. A file with the same name is never overwritten.
4. Its text is saved for search, using `Xenova/all-MiniLM-L6-v2` on your Mac.

If the AI isn't sure, the file waits under **Needs your choice**. Files that fit no folder go to `Misc/`.

---

## Files

Everything Kendall has read. Search by name or folder, open a file, or make a new folder for Kendall to file into.

---

## Ask

Ask a question and Kendall answers from the passages in your files that match it best. Each answer shows where it came from, with the file, page and passage. Follow-up questions work, and past chats are saved on your Mac.

---

## Projects

A project groups files you want to write from. Its folder is `~/Desktop/kendall/Projects/<name>/`.

- **Write**: say what you need. Kendall makes an outline, then writes each section from your files. The draft is saved as each section finishes.
- **Revise**: ask for a change, such as "Make the introduction shorter". Earlier versions are kept.
- **Export**: save as Word or PDF in the project folder. PDF export supports Latin text only, so use Word for other scripts.

Deleting a project moves its folder to the Trash. Your original files stay where they are.

---

## Telegram Bot

Coming in a later release, with a guided setup.

---

## Settings

Choose Groq or a local model in Settings. Each job can use its own model:

| Job         | What it's for                               |
| ----------- | ------------------------------------------- |
| **Filing**  | Choosing a folder for files dropped in Dump |
| **Ask**     | Questions about your files                  |
| **Writing** | Writing and changing documents              |

If the AI can't be reached or its limit is used up, new files wait in Dump and Kendall tries again by itself.

Adding another provider takes one file. See `src/services/llm/types.ts`.

---

## Supported File Types

| Type                    | How it's parsed                                                           |
| ----------------------- | ------------------------------------------------------------------------- |
| PDF                     | `pdfjs-dist` — full text extraction with layout-aware line reconstruction |
| DOCX                    | `mammoth` — structured Word document parsing                              |
| Images (PNG, JPG, JPEG) | `tesseract.js` — OCR runs locally in-process                              |
| Plain text (TXT, MD)    | Direct read                                                               |

---

## Tech Stack

| Layer           | Technology                                                                  |
| --------------- | --------------------------------------------------------------------------- |
| Desktop shell   | [Tauri v2](https://tauri.app) (Rust)                                        |
| Frontend        | React 19, TypeScript, Vite, Tailwind CSS v4                                 |
| Local database  | SQLite via `@tauri-apps/plugin-sql`                                         |
| Embeddings      | `Xenova/all-MiniLM-L6-v2` via `@huggingface/transformers` (runs in-process) |
| AI (cloud)      | Groq (HTTP API)                                                             |
| AI (local)      | Ollama (HTTP API)                                                           |
| PDF parsing     | `pdfjs-dist`                                                                |
| DOCX parsing    | `mammoth`                                                                   |
| OCR             | `tesseract.js`                                                              |
| Document export | `jsPDF`, `docx`                                                             |
| File watching   | `@tauri-apps/plugin-fs` `watch()`                                           |

---

## License

[MIT](LICENSE)
