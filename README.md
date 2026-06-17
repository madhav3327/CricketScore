# CricScore Pro

CricScore Pro is a frontend-only cricket scoring application built with HTML, CSS, and vanilla JavaScript. It lets a scorer create a match, enter teams and players, perform the toss, score both innings ball by ball, and review a full final scorecard.

## Features

- Match setup with team names, player counts, overs, and player validation
- Toss flow with automatic batting and bowling team selection
- Opening batter and bowler selection for both innings
- Live scoring for runs, extras, wickets, strike rotation, and over completion
- Second innings target, required runs, and balls remaining
- New batter and new bowler selection modals
- Undo last scoring action using in-memory state snapshots
- Automatic browser refresh persistence with `localStorage`
- Final result, batting scorecards, bowling scorecards, fall of wickets, and ball history
- Responsive layout for desktop and mobile screens

## How to Run

Open `index.html` directly in a browser. No server, backend, database, or build step is required.

## Folder Structure

```text
CricketScore/
├── index.html
├── style.css
├── script.js
└── README.md
```

## Future Improvements

- multiple saved matches
- backend with Spring Boot or Django
- player career stats
- tournament mode
- PDF scorecard export
- authentication
- admin dashboard
