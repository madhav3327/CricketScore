const app = document.getElementById("app");
const notice = document.getElementById("notice");
const modalBackdrop = document.getElementById("modalBackdrop");
const modalTitle = document.getElementById("modalTitle");
const modalBody = document.getElementById("modalBody");
const modalClose = document.getElementById("modalClose");
const newMatchButton = document.getElementById("newMatchButton");
const STORAGE_KEY = "cricScorePro.matchState.v1";
let modalRequired = false;

const state = {
  screen: "setup",
  teams: [],
  totalOvers: 0,
  toss: null,
  innings: [],
  currentInningsIndex: -1,
  target: null,
  result: "",
  undoStack: [],
  pendingSelection: null,
};

function initializeMatch() {
  state.screen = "setup";
  state.teams = [];
  state.totalOvers = 0;
  state.toss = null;
  state.innings = [];
  state.currentInningsIndex = -1;
  state.target = null;
  state.result = "";
  state.undoStack = [];
  state.pendingSelection = null;
  forceCloseModal();
  clearStoredMatch();
  showNotice("");
  render();
}

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function saveStateForUndo() {
  state.undoStack.push(deepClone({
    screen: state.screen,
    teams: state.teams,
    totalOvers: state.totalOvers,
    toss: state.toss,
    innings: state.innings,
    currentInningsIndex: state.currentInningsIndex,
    target: state.target,
    result: state.result,
    pendingSelection: state.pendingSelection,
  }));
}

function undoLastAction() {
  const previous = state.undoStack.pop();
  if (!previous) {
    showNotice("There is no scoring action to undo.");
    return;
  }

  Object.assign(state, previous, { undoStack: state.undoStack });
  forceCloseModal();
  render();
  showNotice("Last scoring action undone.");
}

function persistState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (error) {
    console.warn("Unable to save match state.", error);
  }
}

function clearStoredMatch() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (error) {
    console.warn("Unable to clear saved match state.", error);
  }
}

function restoreStoredMatch() {
  try {
    const storedState = localStorage.getItem(STORAGE_KEY);
    if (!storedState) return false;

    Object.assign(state, JSON.parse(storedState));
    state.undoStack = Array.isArray(state.undoStack) ? state.undoStack : [];
    state.pendingSelection = state.pendingSelection || null;
    return true;
  } catch (error) {
    console.warn("Unable to restore saved match state.", error);
    clearStoredMatch();
    return false;
  }
}

function showNotice(message) {
  notice.textContent = message;
  notice.classList.toggle("hidden", !message);
}

function createTeams(form) {
  const teamOneName = form.teamOne.value.trim();
  const teamTwoName = form.teamTwo.value.trim();
  const playersPerTeam = Number(form.players.value);
  const overs = Number(form.overs.value);
  const errors = [];

  if (!teamOneName) errors.push("Team 1 name is required.");
  if (!teamTwoName) errors.push("Team 2 name is required.");
  if (teamOneName && teamTwoName && teamOneName.toLowerCase() === teamTwoName.toLowerCase()) {
    errors.push("Team names must be different.");
  }
  if (!Number.isInteger(playersPerTeam) || playersPerTeam < 2) {
    errors.push("Number of players must be at least 2.");
  }
  if (!Number.isInteger(overs) || overs < 1) {
    errors.push("Overs must be at least 1.");
  }

  if (errors.length) {
    renderSetup(errors);
    return;
  }

  state.teams = [
    createTeam(teamOneName, playersPerTeam),
    createTeam(teamTwoName, playersPerTeam),
  ];
  state.totalOvers = overs;
  state.screen = "players";
  render();
}

function createTeam(name, playerCount) {
  return {
    id: globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
    name,
    playerCount,
    players: [],
  };
}

function savePlayers(form) {
  const errors = [];
  state.teams.forEach((team, teamIndex) => {
    const names = [];
    for (let i = 0; i < team.playerCount; i += 1) {
      names.push(form[`team-${teamIndex}-player-${i}`].value.trim());
    }

    const lowerNames = names.map((name) => name.toLowerCase());
    if (names.some((name) => !name)) {
      errors.push(`All player names are required for ${team.name}.`);
    }
    if (new Set(lowerNames).size !== lowerNames.length) {
      errors.push(`Duplicate player names are not allowed inside ${team.name}.`);
    }

    team.players = names.map((name, index) => ({ id: `${team.id}-${index}`, name }));
  });

  if (errors.length) {
    renderPlayers(errors);
    return;
  }

  state.screen = "toss";
  render();
}

function handleToss(winnerId, decision) {
  const winner = state.teams.find((team) => team.id === winnerId);
  const other = state.teams.find((team) => team.id !== winnerId);
  const battingTeam = decision === "bat" ? winner : other;
  const bowlingTeam = decision === "bat" ? other : winner;

  state.toss = {
    winnerId,
    winnerName: winner.name,
    decision,
    firstBattingTeamId: battingTeam.id,
    firstBowlingTeamId: bowlingTeam.id,
  };
  state.screen = "openers";
  render();
}

function startInnings({ battingTeamId, bowlingTeamId, strikerId, nonStrikerId, bowlerId }) {
  const inningsNumber = state.innings.length + 1;
  const battingTeam = getTeam(battingTeamId);
  const bowlingTeam = getTeam(bowlingTeamId);
  const innings = {
    number: inningsNumber,
    battingTeamId,
    bowlingTeamId,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    strikerId,
    nonStrikerId,
    currentBowlerId: bowlerId,
    previousBowlerId: null,
    completed: false,
    extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 },
    batters: battingTeam.players.map((player) => ({
      id: player.id,
      name: player.name,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      status: "not out",
      dismissal: "not out",
    })),
    bowlers: bowlingTeam.players.map((player) => ({
      id: player.id,
      name: player.name,
      balls: 0,
      runs: 0,
      wickets: 0,
    })),
    fallOfWickets: [],
    history: [],
  };

  state.innings.push(innings);
  state.currentInningsIndex = state.innings.length - 1;
  state.screen = "scoring";
  showNotice(`${battingTeam.name} innings started.`);
  render();
}

function recordRuns(runs) {
  const innings = currentInnings();
  if (!innings || innings.completed) return;
  saveStateForUndo();

  const batter = currentBatter();
  const bowler = currentBowler();
  const batterName = batter.name;
  const bowlerName = bowler.name;
  innings.runs += runs;
  innings.legalBalls += 1;
  batter.runs += runs;
  batter.balls += 1;
  if (runs === 4) batter.fours += 1;
  if (runs === 6) batter.sixes += 1;
  bowler.runs += runs;
  bowler.balls += 1;

  if (runs % 2 === 1) rotateStrike();
  addHistory({ runs, legal: true, batterName, bowlerName });
  afterLegalBall();
}

function handleExtra(type, runs = 0) {
  const innings = currentInnings();
  if (!innings || innings.completed) return;
  saveStateForUndo();

  const batter = currentBatter();
  const bowler = currentBowler();
  const batterName = batter.name;
  const bowlerName = bowler.name;
  let legal = false;
  let totalRuns = 0;

  if (type === "wide") {
    totalRuns = 1;
    innings.extras.wides += 1;
    bowler.runs += 1;
  }

  if (type === "noBall") {
    totalRuns = 1 + runs;
    innings.extras.noBalls += 1;
    bowler.runs += totalRuns;
    batter.runs += runs;
    if (runs === 4) batter.fours += 1;
    if (runs === 6) batter.sixes += 1;
    if (runs % 2 === 1) rotateStrike();
  }

  if (type === "deadBall") {
    addHistory({ runs: 0, extraType: "Dead Ball", legal: false, batterName, bowlerName });
    renderScoreboard();
    return;
  }

  if (type === "bye" || type === "legBye") {
    legal = true;
    totalRuns = runs;
    innings.legalBalls += 1;
    batter.balls += 1;
    bowler.balls += 1;
    if (type === "bye") innings.extras.byes += runs;
    if (type === "legBye") innings.extras.legByes += runs;
    if (runs % 2 === 1) rotateStrike();
  }

  innings.runs += totalRuns;
  addHistory({ runs: totalRuns, extraType: formatExtra(type, runs), legal, batterName, bowlerName });
  legal ? afterLegalBall() : renderScoreboard();
}

function handleWicket(type, outBatterId = null) {
  const innings = currentInnings();
  if (!innings || innings.completed) return;
  saveStateForUndo();

  const bowler = currentBowler();
  const striker = currentBatter();
  const batterName = striker.name;
  const bowlerName = bowler.name;
  let dismissedId = striker.id;
  let runsAdded = 0;
  const bowlerCreditedTypes = ["Bowled", "Catch", "Stumped", "Hit Wicket"];

  if (type === "Run Out" || type === "Run Out + Single") {
    dismissedId = outBatterId;
  }
  if (type === "Run Out + Single") {
    runsAdded = 1;
    innings.runs += 1;
    rotateStrike();
  }

  const dismissed = innings.batters.find((batter) => batter.id === dismissedId);
  dismissed.status = "out";
  dismissed.dismissal = bowlerCreditedTypes.includes(type) ? `${type} b ${bowler.name}` : `${type}`;

  innings.wickets += 1;
  innings.legalBalls += 1;
  striker.balls += 1;
  bowler.balls += 1;
  if (bowlerCreditedTypes.includes(type)) bowler.wickets += 1;

  innings.fallOfWickets.push({
    score: innings.runs,
    wicket: innings.wickets,
    batter: dismissed.name,
    over: getOverText(innings.legalBalls),
  });

  addHistory({ runs: runsAdded, wicketType: type, legal: true, batterName, bowlerName });

  if (isAllOut(innings)) {
    afterLegalBall();
    return;
  }

  selectNextBatter(dismissedId, () => afterLegalBall());
}

function rotateStrike() {
  const innings = currentInnings();
  [innings.strikerId, innings.nonStrikerId] = [innings.nonStrikerId, innings.strikerId];
}

function afterLegalBall() {
  const innings = currentInnings();

  if (shouldEndSecondInningsByTarget()) {
    endInnings();
    return;
  }

  if (innings.legalBalls >= state.totalOvers * 6 || isAllOut(innings)) {
    endInnings();
    return;
  }

  if (innings.legalBalls > 0 && innings.legalBalls % 6 === 0) {
    completeOver();
    return;
  }

  renderScoreboard();
}

function completeOver() {
  rotateStrike();
  const innings = currentInnings();
  innings.previousBowlerId = innings.currentBowlerId;
  selectNewBowler();
}

function selectNewBowler() {
  const innings = currentInnings();
  const bowlingTeam = getTeam(innings.bowlingTeamId);
  state.pendingSelection = { type: "newBowler" };
  persistState();
  openModal("Select new bowler", `
    <form id="newBowlerForm" class="grid">
      <label class="field">
        <span>Bowler</span>
        <select name="bowler" required>
          ${bowlingTeam.players.map((player) => `
            <option value="${player.id}" ${player.id === innings.previousBowlerId ? "disabled" : ""}>
              ${escapeHtml(player.name)}${player.id === innings.previousBowlerId ? " (previous over)" : ""}
            </option>
          `).join("")}
        </select>
      </label>
      <button class="primary-button" type="submit">Continue</button>
    </form>
  `, true);

  document.getElementById("newBowlerForm").addEventListener("submit", (event) => {
    event.preventDefault();
    innings.currentBowlerId = event.currentTarget.bowler.value;
    state.pendingSelection = null;
    forceCloseModal();
    renderScoreboard();
    persistState();
  });
}

function selectNextBatter(dismissedId, onSelected) {
  const innings = currentInnings();
  const available = innings.batters.filter((batter) => (
    batter.status !== "out" &&
    batter.id !== innings.strikerId &&
    batter.id !== innings.nonStrikerId
  ));

  if (!available.length) {
    state.pendingSelection = null;
    onSelected();
    return;
  }

  state.pendingSelection = { type: "nextBatter", dismissedId };
  persistState();
  openModal("Select next batter", `
    <form id="nextBatterForm" class="grid">
      <label class="field">
        <span>Next batter</span>
        <select name="batter" required>
          ${available.map((batter) => `<option value="${batter.id}">${escapeHtml(batter.name)}</option>`).join("")}
        </select>
      </label>
      <button class="primary-button" type="submit">Continue</button>
    </form>
  `, true);

  document.getElementById("nextBatterForm").addEventListener("submit", (event) => {
    event.preventDefault();
    if (dismissedId === innings.strikerId) {
      innings.strikerId = event.currentTarget.batter.value;
    } else {
      innings.nonStrikerId = event.currentTarget.batter.value;
    }
    state.pendingSelection = null;
    forceCloseModal();
    onSelected();
  });
}

function endInnings() {
  const innings = currentInnings();
  innings.completed = true;
  forceCloseModal();

  if (innings.number === 1) {
    state.target = innings.runs + 1;
    state.screen = "inningsBreak";
    showNotice(`Target set: ${state.target}`);
  } else {
    state.result = calculateResult();
    state.screen = "scorecard";
    showNotice("Match complete.");
  }
  render();
}

function calculateResult() {
  const first = state.innings[0];
  const second = state.innings[1];
  const firstTeam = getTeam(first.battingTeamId);
  const secondTeam = getTeam(second.battingTeamId);

  if (second.runs >= state.target) {
    return `${secondTeam.name} won by ${getTeam(second.battingTeamId).playerCount - 1 - second.wickets} wickets`;
  }
  if (second.runs === first.runs) {
    return "Match tied";
  }
  return `${firstTeam.name} won by ${first.runs - second.runs} runs`;
}

function render() {
  if (state.screen === "setup") renderSetup();
  if (state.screen === "players") renderPlayers();
  if (state.screen === "toss") renderToss();
  if (state.screen === "openers") renderOpeners(state.toss.firstBattingTeamId, state.toss.firstBowlingTeamId, 1);
  if (state.screen === "inningsBreak") renderInningsBreak();
  if (state.screen === "secondOpeners") renderOpeners(state.innings[0].bowlingTeamId, state.innings[0].battingTeamId, 2);
  if (state.screen === "scoring") renderScoreboard();
  if (state.screen === "scorecard") renderScorecard();
  persistState();
  restorePendingSelection();
}

function restorePendingSelection() {
  if (state.screen !== "scoring" || !state.pendingSelection) return;

  if (state.pendingSelection.type === "newBowler") {
    selectNewBowler();
  }

  if (state.pendingSelection.type === "nextBatter") {
    selectNextBatter(state.pendingSelection.dismissedId, () => afterLegalBall());
  }
}

function renderSetup(errors = []) {
  app.innerHTML = `
    <section class="card">
      <h2 class="section-title">Match Setup</h2>
      <form id="setupForm" class="grid">
        <div class="form-grid">
          <label class="field">
            <span>Team 1 name</span>
            <input name="teamOne" placeholder="India" required>
          </label>
          <label class="field">
            <span>Team 2 name</span>
            <input name="teamTwo" placeholder="Australia" required>
          </label>
          <label class="field">
            <span>Players per team</span>
            <input name="players" type="number" min="2" value="5" required>
          </label>
          <label class="field">
            <span>Overs</span>
            <input name="overs" type="number" min="1" value="2" required>
          </label>
        </div>
        ${renderErrors(errors)}
        <div class="actions">
          <button class="primary-button" type="submit">Add Players</button>
        </div>
      </form>
    </section>
  `;
  document.getElementById("setupForm").addEventListener("submit", (event) => {
    event.preventDefault();
    createTeams(event.currentTarget);
  });
}

function renderPlayers(errors = []) {
  app.innerHTML = `
    <form id="playersForm" class="grid">
      <div class="grid two">
        ${state.teams.map((team, teamIndex) => `
          <section class="card">
            <h2 class="section-title">${escapeHtml(team.name)} Players</h2>
            <div class="grid">
              ${Array.from({ length: team.playerCount }, (_, playerIndex) => `
                <label class="field">
                  <span>Player ${playerIndex + 1}</span>
                  <input name="team-${teamIndex}-player-${playerIndex}" required placeholder="Player name">
                </label>
              `).join("")}
            </div>
          </section>
        `).join("")}
      </div>
      ${renderErrors(errors)}
      <div class="actions">
        <button class="primary-button" type="submit">Continue to Toss</button>
      </div>
    </form>
  `;
  document.getElementById("playersForm").addEventListener("submit", (event) => {
    event.preventDefault();
    savePlayers(event.currentTarget);
  });
}

function renderToss() {
  app.innerHTML = `
    <section class="card">
      <h2 class="section-title">Toss</h2>
      <form id="tossForm" class="grid">
        <label class="field">
          <span>Who won the toss?</span>
          <select name="winner" required>
            ${state.teams.map((team) => `<option value="${team.id}">${escapeHtml(team.name)}</option>`).join("")}
          </select>
        </label>
        <label class="field">
          <span>What did they choose?</span>
          <select name="decision" required>
            <option value="bat">Bat</option>
            <option value="bowl">Bowl</option>
          </select>
        </label>
        <button class="primary-button" type="submit">Select Openers</button>
      </form>
    </section>
  `;
  document.getElementById("tossForm").addEventListener("submit", (event) => {
    event.preventDefault();
    handleToss(event.currentTarget.winner.value, event.currentTarget.decision.value);
  });
}

function renderOpeners(battingTeamId, bowlingTeamId, inningsNumber) {
  const battingTeam = getTeam(battingTeamId);
  const bowlingTeam = getTeam(bowlingTeamId);
  app.innerHTML = `
    <section class="card">
      <p class="eyebrow">Innings ${inningsNumber}</p>
      <h2 class="section-title">${escapeHtml(battingTeam.name)} openers</h2>
      <form id="openersForm" class="grid">
        <div class="form-grid">
          <label class="field">
            <span>Striker</span>
            <select name="striker" required>${playerOptions(battingTeam)}</select>
          </label>
          <label class="field">
            <span>Non-striker</span>
            <select name="nonStriker" required>${playerOptions(battingTeam)}</select>
          </label>
          <label class="field">
            <span>Opening bowler</span>
            <select name="bowler" required>${playerOptions(bowlingTeam)}</select>
          </label>
        </div>
        <div id="openerErrors"></div>
        <button class="primary-button" type="submit">Start Innings</button>
      </form>
    </section>
  `;
  document.getElementById("openersForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (form.striker.value === form.nonStriker.value) {
      document.getElementById("openerErrors").innerHTML = renderErrors(["Striker and non-striker cannot be the same player."]);
      return;
    }
    startInnings({
      battingTeamId,
      bowlingTeamId,
      strikerId: form.striker.value,
      nonStrikerId: form.nonStriker.value,
      bowlerId: form.bowler.value,
    });
  });
}

function renderInningsBreak() {
  const innings = state.innings[0];
  app.innerHTML = `
    <section class="card">
      <p class="eyebrow">Innings break</p>
      <h2 class="section-title">${escapeHtml(getTeam(innings.battingTeamId).name)} made ${innings.runs}/${innings.wickets}</h2>
      <p class="muted">Overs: ${getOverText(innings.legalBalls)}. ${escapeHtml(getTeam(innings.bowlingTeamId).name)} need ${state.target} to win.</p>
      <div class="actions">
        <button class="primary-button" id="secondInningsButton" type="button">Set Second Innings Openers</button>
      </div>
    </section>
    ${renderInningsSummary(innings)}
  `;
  document.getElementById("secondInningsButton").addEventListener("click", () => {
    state.screen = "secondOpeners";
    render();
  });
}

function renderScoreboard() {
  const innings = currentInnings();
  const battingTeam = getTeam(innings.battingTeamId);
  const bowlingTeam = getTeam(innings.bowlingTeamId);
  const ballsRemaining = state.totalOvers * 6 - innings.legalBalls;
  const required = state.target ? Math.max(state.target - innings.runs, 0) : 0;
  app.innerHTML = `
    <section class="score-hero">
      <div>
        <p class="eyebrow">${escapeHtml(battingTeam.name)} batting</p>
        <p class="score-main">${innings.runs}/${innings.wickets}</p>
        <p class="score-sub">Overs ${getOverText(innings.legalBalls)} / ${state.totalOvers}.0 vs ${escapeHtml(bowlingTeam.name)}</p>
      </div>
      ${state.target ? `
        <div class="target-box">
          <strong>Target ${state.target}</strong>
          <p class="score-sub">${required} required from ${ballsRemaining} balls</p>
        </div>
      ` : ""}
    </section>

    <section class="stat-strip">
      <div class="stat"><span class="muted">Striker</span><strong>${playerPill(currentBatter().name, true)}</strong></div>
      <div class="stat"><span class="muted">Non-striker</span><strong>${playerPill(nonStriker().name, false)}</strong></div>
      <div class="stat"><span class="muted">Bowler</span><strong>${escapeHtml(currentBowler().name)} (${getOverText(currentBowler().balls)})</strong></div>
    </section>

    <section class="card">
      <h2 class="section-title">Score This Ball</h2>
      <div class="score-buttons">
        ${[0, 1, 2, 3, 4, 6].map((runs) => `<button class="score-button run" data-runs="${runs}" type="button">${runs === 0 ? "Dot" : runs}</button>`).join("")}
        <button class="score-button" id="extrasButton" type="button">Extras</button>
        <button class="score-button wicket" id="outButton" type="button">Out</button>
        <button class="secondary-button" id="undoButton" type="button">Undo Last Ball</button>
      </div>
    </section>

    <div class="grid two">
      ${renderBattingTable(innings)}
      ${renderBowlingTable(innings)}
    </div>
    <div class="grid two">
      ${renderExtrasCard(innings)}
      ${renderHistory(innings)}
    </div>
  `;

  document.querySelectorAll("[data-runs]").forEach((button) => {
    button.addEventListener("click", () => recordRuns(Number(button.dataset.runs)));
  });
  document.getElementById("extrasButton").addEventListener("click", showExtrasModal);
  document.getElementById("outButton").addEventListener("click", showWicketModal);
  document.getElementById("undoButton").addEventListener("click", undoLastAction);
}

function renderScorecard() {
  app.innerHTML = `
    <section class="score-hero">
      <div>
        <p class="eyebrow">Final Result</p>
        <p class="score-main">${escapeHtml(state.result)}</p>
        <p class="score-sub">${scoreLine(state.innings[0])} | ${scoreLine(state.innings[1])}</p>
      </div>
    </section>
    ${state.innings.map((innings) => renderInningsSummary(innings)).join("")}
  `;
}

function renderInningsSummary(innings) {
  return `
    <section class="grid">
      <div class="card">
        <h2 class="section-title">${escapeHtml(getTeam(innings.battingTeamId).name)} ${innings.runs}/${innings.wickets} (${getOverText(innings.legalBalls)})</h2>
        <p class="muted">Extras: ${totalExtras(innings)} (${innings.extras.wides}w, ${innings.extras.noBalls}nb, ${innings.extras.byes}b, ${innings.extras.legByes}lb)</p>
      </div>
      <div class="grid two">
        ${renderBattingTable(innings)}
        ${renderBowlingTable(innings)}
      </div>
      <div class="grid two">
        ${renderFallOfWickets(innings)}
        ${renderHistory(innings)}
      </div>
    </section>
  `;
}

function renderBattingTable(innings) {
  return `
    <section class="card compact">
      <h2 class="section-title">Batting</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Batter</th><th>R</th><th>B</th><th>4s</th><th>6s</th><th>SR</th><th>Dismissal</th></tr></thead>
          <tbody>
            ${innings.batters.map((batter) => `
              <tr class="${batter.id === innings.strikerId ? "current-row" : ""}">
                <td>${escapeHtml(batter.name)}${batter.id === innings.strikerId ? " *" : ""}</td>
                <td>${batter.runs}</td>
                <td>${batter.balls}</td>
                <td>${batter.fours}</td>
                <td>${batter.sixes}</td>
                <td>${strikeRate(batter)}</td>
                <td>${escapeHtml(batter.dismissal)}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function renderBowlingTable(innings) {
  return `
    <section class="card compact">
      <h2 class="section-title">Bowling</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Bowler</th><th>Overs</th><th>Runs</th><th>Wickets</th><th>Legal Balls</th><th>Economy</th></tr></thead>
          <tbody>
            ${innings.bowlers.map((bowler) => `
              <tr class="${bowler.id === innings.currentBowlerId ? "current-row" : ""}">
                <td>${escapeHtml(bowler.name)}</td>
                <td>${getOverText(bowler.balls)}</td>
                <td>${bowler.runs}</td>
                <td>${bowler.wickets}</td>
                <td>${bowler.balls}</td>
                <td>${economy(bowler)}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function renderExtrasCard(innings) {
  return `
    <section class="card compact">
      <h2 class="section-title">Extras</h2>
      <div class="stat-strip">
        <div><span class="badge">Wides ${innings.extras.wides}</span></div>
        <div><span class="badge">No Balls ${innings.extras.noBalls}</span></div>
        <div><span class="badge">Byes ${innings.extras.byes}</span></div>
        <div><span class="badge">Leg Byes ${innings.extras.legByes}</span></div>
        <div><span class="badge">Total ${totalExtras(innings)}</span></div>
      </div>
    </section>
  `;
}

function renderFallOfWickets(innings) {
  return `
    <section class="card compact">
      <h2 class="section-title">Fall of Wickets</h2>
      <div class="fow-list">
        ${innings.fallOfWickets.length ? innings.fallOfWickets.map((item) => `
          <div class="fow-item">${item.wicket}-${item.score}: ${escapeHtml(item.batter)} (${item.over})</div>
        `).join("") : `<p class="muted">No wickets fell.</p>`}
      </div>
    </section>
  `;
}

function renderHistory(innings) {
  const recent = innings.history.slice().reverse();
  return `
    <section class="card compact">
      <h2 class="section-title">Ball History</h2>
      <div class="history-list">
        ${recent.length ? recent.map((ball) => `
          <div class="history-item">
            <strong>${ball.over}</strong> ${escapeHtml(ball.batter)} vs ${escapeHtml(ball.bowler)}:
            ${ball.runs} run${ball.runs === 1 ? "" : "s"}
            ${ball.extraType ? `<span class="badge">${escapeHtml(ball.extraType)}</span>` : ""}
            ${ball.wicketType ? `<span class="badge">${escapeHtml(ball.wicketType)}</span>` : ""}
            <span class="badge">${ball.score}</span>
          </div>
        `).join("") : `<p class="muted">No balls scored yet.</p>`}
      </div>
    </section>
  `;
}

function showExtrasModal() {
  openModal("Extras", `
    <div class="grid">
      <div class="choice-row">
        <button class="choice-button" data-extra="wide" type="button">Wide</button>
        <button class="choice-button" data-extra="deadBall" type="button">Dead Ball</button>
      </div>
      <div>
        <p class="muted">No Ball with bat runs</p>
        <div class="choice-row">${[0, 1, 2, 3, 4, 6].map((runs) => `<button class="choice-button" data-noball="${runs}" type="button">NB + ${runs}</button>`).join("")}</div>
      </div>
      <div>
        <p class="muted">Byes</p>
        <div class="choice-row">${[1, 2, 3, 4].map((runs) => `<button class="choice-button" data-bye="${runs}" type="button">${runs}</button>`).join("")}</div>
      </div>
      <div>
        <p class="muted">Leg Byes</p>
        <div class="choice-row">${[1, 2, 3, 4].map((runs) => `<button class="choice-button" data-legbye="${runs}" type="button">${runs}</button>`).join("")}</div>
      </div>
    </div>
  `);

  modalBody.querySelectorAll("[data-extra]").forEach((button) => {
    button.addEventListener("click", () => {
      closeModal();
      handleExtra(button.dataset.extra);
    });
  });
  modalBody.querySelectorAll("[data-noball]").forEach((button) => {
    button.addEventListener("click", () => {
      closeModal();
      handleExtra("noBall", Number(button.dataset.noball));
    });
  });
  modalBody.querySelectorAll("[data-bye]").forEach((button) => {
    button.addEventListener("click", () => {
      closeModal();
      handleExtra("bye", Number(button.dataset.bye));
    });
  });
  modalBody.querySelectorAll("[data-legbye]").forEach((button) => {
    button.addEventListener("click", () => {
      closeModal();
      handleExtra("legBye", Number(button.dataset.legbye));
    });
  });
}

function showWicketModal() {
  openModal("Wicket", `
    <div class="grid">
      <div class="choice-row">
        ${["Bowled", "Catch", "Run Out", "Run Out + Single", "Stumped", "Hit Wicket"].map((type) => `
          <button class="choice-button" data-wicket="${type}" type="button">${type}</button>
        `).join("")}
      </div>
    </div>
  `);

  modalBody.querySelectorAll("[data-wicket]").forEach((button) => {
    button.addEventListener("click", () => {
      const type = button.dataset.wicket;
      if (type.startsWith("Run Out")) {
        showRunOutChoice(type);
        return;
      }
      closeModal();
      handleWicket(type);
    });
  });
}

function showRunOutChoice(type) {
  const striker = currentBatter();
  const runner = nonStriker();
  modalTitle.textContent = "Who is out?";
  modalBody.innerHTML = `
    <div class="choice-row">
      <button class="choice-button" data-out="${striker.id}" type="button">${escapeHtml(striker.name)}</button>
      <button class="choice-button" data-out="${runner.id}" type="button">${escapeHtml(runner.name)}</button>
    </div>
  `;
  modalBody.querySelectorAll("[data-out]").forEach((button) => {
    button.addEventListener("click", () => {
      closeModal();
      handleWicket(type, button.dataset.out);
    });
  });
}

function addHistory({ runs, extraType = null, wicketType = null, legal, batterName, bowlerName }) {
  const innings = currentInnings();
  innings.history.push({
    innings: innings.number,
    over: legal ? getOverText(innings.legalBalls) : `${Math.floor(innings.legalBalls / 6)}.${innings.legalBalls % 6}`,
    batter: batterName,
    bowler: bowlerName,
    runs,
    extraType,
    wicketType,
    legal,
    score: `${innings.runs}/${innings.wickets}`,
  });
}

function shouldEndSecondInningsByTarget() {
  const innings = currentInnings();
  return innings.number === 2 && innings.runs >= state.target;
}

function isAllOut(innings) {
  return innings.wickets >= getTeam(innings.battingTeamId).playerCount - 1;
}

function currentInnings() {
  return state.innings[state.currentInningsIndex];
}

function getTeam(teamId) {
  return state.teams.find((team) => team.id === teamId);
}

function currentBatter() {
  const innings = currentInnings();
  return innings.batters.find((batter) => batter.id === innings.strikerId);
}

function nonStriker() {
  const innings = currentInnings();
  return innings.batters.find((batter) => batter.id === innings.nonStrikerId);
}

function currentBowler() {
  const innings = currentInnings();
  return innings.bowlers.find((bowler) => bowler.id === innings.currentBowlerId);
}

function totalExtras(innings) {
  return innings.extras.wides + innings.extras.noBalls + innings.extras.byes + innings.extras.legByes;
}

function getOverText(balls) {
  return `${Math.floor(balls / 6)}.${balls % 6}`;
}

function strikeRate(batter) {
  return batter.balls ? ((batter.runs / batter.balls) * 100).toFixed(2) : "0.00";
}

function economy(bowler) {
  return bowler.balls ? ((bowler.runs / bowler.balls) * 6).toFixed(2) : "0.00";
}

function scoreLine(innings) {
  return `${getTeam(innings.battingTeamId).name} ${innings.runs}/${innings.wickets} (${getOverText(innings.legalBalls)})`;
}

function formatExtra(type, runs) {
  const labels = {
    wide: "Wide",
    noBall: `No Ball${runs ? ` + ${runs}` : ""}`,
    bye: `Bye ${runs}`,
    legBye: `Leg Bye ${runs}`,
    deadBall: "Dead Ball",
  };
  return labels[type];
}

function playerOptions(team) {
  return team.players.map((player) => `<option value="${player.id}">${escapeHtml(player.name)}</option>`).join("");
}

function playerPill(name, striker) {
  return `<span class="player-pill ${striker ? "striker" : ""}">${escapeHtml(name)}${striker ? " *" : ""}</span>`;
}

function renderErrors(errors) {
  return errors.length ? `<ul class="error-list">${errors.map((error) => `<li>${escapeHtml(error)}</li>`).join("")}</ul>` : "";
}

function openModal(title, body, required = false) {
  modalRequired = required;
  modalTitle.textContent = title;
  modalBody.innerHTML = body;
  modalClose.classList.toggle("hidden", required);
  modalBackdrop.classList.remove("hidden");
}

function closeModal() {
  if (modalRequired) return;
  forceCloseModal();
}

function forceCloseModal() {
  modalRequired = false;
  modalBackdrop.classList.add("hidden");
  modalClose.classList.remove("hidden");
  modalTitle.textContent = "";
  modalBody.innerHTML = "";
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

modalClose.addEventListener("click", closeModal);
modalBackdrop.addEventListener("click", (event) => {
  if (event.target === modalBackdrop) closeModal();
});
newMatchButton.addEventListener("click", initializeMatch);

if (restoreStoredMatch()) {
  render();
  showNotice("Saved match restored.");
} else {
  initializeMatch();
}
