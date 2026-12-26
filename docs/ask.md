# Ask about the family

On desktop, a deliberately faint sparkle at the bottom left opens a small chat for
questions such as "Who was Karl?". It is not advertised in the menu or the tour. The
answers come from a local model in [Ollama](https://ollama.com) on the computer of the
person asking. The browser talks to it directly (`127.0.0.1:11434`), so it also works
when the app runs on Vercel, costs nothing and never passes through the server.

## Setup (once per computer)

**Windows:** download the setup file in the chat and double-click it. It installs Ollama
if missing (`winget`), adds the address of the app to `OLLAMA_ORIGINS`, restarts Ollama
and loads `gemma3:4b` if there is no model yet. No administrator rights needed. The file is
made in the browser (`app/src/components/ask/windowsSetup.ts`) and not signed, so the browser
and Windows warn about it.

**Mac, Linux or by hand:** the chat lists these steps, ticks them off and connects by itself
afterwards. A web page cannot run commands, so step 2 is copied and pasted.

1. Install Ollama. On Windows and macOS it starts with the computer.
2. Allow the address of the app, then restart Ollama. On Windows:
   `setx OLLAMA_ORIGINS "https://tree.example.org"`. On macOS:
   `launchctl setenv OLLAMA_ORIGINS "https://tree.example.org"` (lasts until the next
   restart of the Mac). Linux: see the [Ollama FAQ](https://docs.ollama.com/faq).
   An existing value is replaced; separate several addresses with commas.
3. Download a model: the button in the chat loads `gemma3:4b`, or any other with `ollama pull`. With several, choose one at the top of the chat.

Chrome may ask once whether the page may reach this device. Safari blocks such requests
from https pages.

## What the model gets

- Only from the tree as the member sees it (`app/src/family/ask.ts`). No database access,
  no tools: it can only answer.
- Someone is named: that person with notes, plus the basics of two generations around
  them and their siblings.
- "My ancestors" or "my grandparents": the basics of those ancestors.
- Jobs or places: only those, each with a few names.
- Otherwise ("who is the oldest?"): the basics of everyone visible.
- Never photos, documents, links, accounts or email addresses.

Everything stays on the computer: Ollama's cloud models are not offered. The conversation
is gone once the chat is closed; only the chosen model is remembered.

## Speed

Most of the waiting is the model reading, so the text is kept short. The model is loaded
when the chat opens and stays loaded for 30 minutes. `ollama ps` shows whether it runs on
the graphics card (`100% GPU`) or the much slower processor. A smaller model such as
`gemma3:1b` is faster but makes more mistakes.

## Worth knowing

The suggested questions change every time and only cover what the tree can answer.
Answers are shown with lists and bold text; links and images in them are never loaded.

`OLLAMA_ORIGINS` gives the app's address access to all of Ollama's interface, including
downloading and deleting models. Enter only the exact address, never `*`.
