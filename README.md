# Uno After Hours

A two-player Uno game for the CS 316 final project. Play the computer or create a six-digit room code and play someone online. Both modes use the same rules engine on the server. The game uses HTML, CSS, vanilla JavaScript, JSON, and Node.js built-in modules only.

## Run locally

1. Open Terminal in the project folder. Use Node.js 20 or newer.
2. Run `npm test` and then `npm start`.
3. Open http://localhost:3000. Use a separate browser profile, private window, or device for the second player so the two logins do not share cookies.

## Deploy on Render

Upload the project files to a new GitHub repository, keeping the `public/` and `test/` folders intact. GitHub should show `package.json` and `server.js` in the repository root. Include `.gitignore`; if Finder hides it, press Command + Shift + Period to show hidden files, or create it directly in GitHub. Do not upload `data/`.

In Render create a **Web Service** from that repo. Language: **Node**. Branch: **main**. Root Directory: blank. Build Command: **npm install**. Start Command: **npm start**. The free web service can be used under the assignment's storage exception. No environment variables are required on the free plan.

Account JSON files are stored on the server in `data/` by default and never served to browsers. Render's free instance can lose those files across deploys, restarts, or spin-downs. If using a persistent mount, set `DATA_DIR` to the mount path. Sessions and in-progress matches are in memory.

Open the actual `.onrender.com` link from the service dashboard, test it, and submit that webpage link in Canvas. Invite `erru227@uky.edu` to the GitHub repository as the assignment requests.

## Play and grade

- Create an account, choose Ember, Tide, or Orchid, and confirm you land in the main menu. On the login screen, try a wrong password and test Remember username with a refresh.
- Try Computer Battle. Look for the opening deal, draw animation, and card movement to the discard pile. The table shows active color and whose turn it is. Call Uno before playing your second-to-last card or while you have one; the opponent can catch a missed call before the next play or draw.
- Create an online room on one device and join it from another. Complete a match and confirm the winner receives one win and 15 coins. Forfeit a second live match using Main Menu or Log out to verify it records a loss and rewards the other player.
- Start another live match and turn off Wi-Fi on one device. After roughly ten seconds without a heartbeat, the connected player should see a disruption, with no wins, losses, or coins added. Reconnect the other device: it should be able to return to the menu without logging in again.
- Win twice to earn a 30-coin cosmetic. Try a purchase before you have enough coins, then buy it when you do. Equip it in Inventory and check the card back or table in a new match. Log out and log back in from another device to check wins, currency, ownership, and selected cosmetics.
- Try Logout with Wi-Fi off. It should alert and leave the signed-in view in place. With Wi-Fi on, successful logout returns to the login screen and clears the password.

Rules choices: A number card opens the discard pile. In a two-player match, Reverse and Skip have the same effect. Wild Draw Four requires having no card of the active color. A matching drawn card can be played or passed. Computer matches abandoned through Main Menu or Logout do not affect the record; the explicit Forfeit button ends the computer match without changing rankings. Wins from both modes appear together on the leaderboard.
