# linux
LFCA course

## Flash Cards app

A digital flash card app for studying. Open `index.html` in any modern browser (double-click it, or run `open index.html`). Nothing to install.

- **Courses and decks**: create a course, add as many decks as you like, and write question/answer cards in each deck.
- **Test mode**: pick which decks to include, optionally shuffle, then flip each card to reveal the answer and mark whether you got it right or wrong. Keyboard: `Space` flips, `Y` marks right, `N` marks wrong.
- **Results**: your score, how it compares to your last test, the cards you missed, and a one-click retry of just those cards.
- **Progress**: a score-over-time chart, accuracy per deck, the cards you miss most, and a full test history.

### Starting the app

Double-click `start.command`. It starts a small local server if one isn't already running and opens http://localhost:8000 in your browser.

### Where your cards are kept

Everything is saved in your browser's local storage and stays there across refreshes, closing the browser, and restarting your computer. The browser keeps that data separately for each exact address, so:

- Always open the app at **http://localhost:8000**. `127.0.0.1:8000`, a different port, or opening `index.html` directly will each show an empty app (your cards are still safe under `localhost:8000`).
- Clearing your browser's history or site data for `localhost` deletes your cards.

When you have changes that aren't in a backup yet, the top bar shows **Back up**. Click it to download a backup file; **Import** restores one (or moves your cards to another browser or computer).
