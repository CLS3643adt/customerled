import { createSarah } from "./src/engine.js";
import { RULE_SUMMARY } from "./src/schedule-rule.js";

const sarah = createSarah();

function wrap(text, width = 88) {
  const words = String(text).split(" ");
  const lines = [];
  let line = "";
  for (const word of words) {
    if (!line) line = word;
    else if (line.length + 1 + word.length > width) {
      lines.push(line);
      line = word;
    } else line = `${line} ${word}`;
  }
  if (line) lines.push(line);
  return lines;
}

function say(text) {
  console.log(text);
}

function quote(text) {
  for (const line of wrap(text)) say(`  ${line}`);
}

function printBoard() {
  const board = sarah.snapshot();
  say(`Demo clock: ${board.nowLabel}`);
  say("");
  for (const visit of board.appointments) {
    const status = board.labels.status[visit.status] ?? visit.status;
    const decision = board.labels.decision[visit.confirmation.decision] ?? visit.confirmation.decision;
    const reason = board.labels.reason[visit.confirmation.reason] ?? visit.confirmation.reason;
    say(`${visit.id}  ${visit.clientName}  ${visit.jobType}`);
    say(`  ${visit.windowLabel}`);
    say(`  ${visit.mobile}  ${visit.address}`);
    say(`  ${status}  ·  ${decision}  ·  ${reason}`);
    quote(visit.confirmation.detail);
    if (visit.note) quote(`Demo note: ${visit.note}`);
    say("");
  }
}

function printMessages(title, messages) {
  say(title);
  if (messages.length === 0) {
    say("  None.");
    say("");
    return;
  }
  for (const message of messages) {
    const when = message.status === "recorded" ? message.sentLabel : message.plannedLabel;
    say(`  ${message.id}  ${message.status}  ${message.templateId}  ${message.clientName}  ${when}`);
    quote(`"${message.body}"`);
  }
  say("");
}

function printAction(title, action) {
  say(`--- ${title} ---`);
  say(action.notice);
  if (!action.ok) {
    say("That step did not send a message.");
    process.exitCode = 1;
  }
  say("");
}

function printLog() {
  const board = sarah.snapshot();
  printMessages("Recorded by the mock sender", board.messages.filter((message) => message.status === "recorded"));
  printMessages("Still queued", board.messages.filter((message) => message.status === "queued"));
  if (board.tasks.length === 0) {
    say("Scheduler tasks: none.");
  } else {
    say("Scheduler tasks:");
    for (const task of board.tasks) {
      say(`  ${task.id}  ${task.clientName}  ${task.createdLabel}`);
      quote(task.detail);
    }
  }
  say("");
  say(`Mock sender recorded ${board.recordedCount} messages. Nothing was sent to a phone network.`);
}

function demo() {
  say("Sarah · SMS contact centre");
  say("Local prototype for Service Cloud and Field Service. The mock sender records messages on this machine.");
  say("");
  say(`Rule: ${RULE_SUMMARY}`);
  say("");
  printBoard();
  const before = sarah.snapshot();
  printMessages("Already recorded", before.messages.filter((message) => message.status === "recorded"));
  printMessages("Waiting in the queue", before.messages.filter((message) => message.status === "queued"));

  printAction("Jump the clock to the first 48-hour send", sarah.jumpToNextSend());
  printAction("Margaret Chen replies YES", sarah.applyReply("SA-10421", "YES"));
  printAction("Jump the clock to the next 48-hour send", sarah.jumpToNextSend());
  printAction("Priya Nair replies NO", sarah.applyReply("SA-10455", "NO"));
  printAction("Send the missed-appointment follow-up to Tom Nguyen", sarah.sendTemplate("SA-10390", "missed_appointment"));
  printAction("Tom Nguyen replies YES to ask for a new time", sarah.applyReply("SA-10390", "YES"));
  printAction("Aisha Rahman: technician on the way", sarah.sendTemplate("SA-10388", "technician_on_the_way"));
  printAction("Aisha Rahman: job complete", sarah.sendTemplate("SA-10388", "job_complete"));
  printLog();
}

function templates() {
  const board = sarah.snapshot();
  for (const template of board.templates) {
    const who = template.manual ? "Agent can send" : "Sarah sends this";
    say(`${template.name}  (${template.id})  ${who}`);
    say(`  When: ${template.when}`);
    quote(template.body);
    say("");
  }
}

const command = process.argv[2] ?? "demo";
if (command === "demo") demo();
else if (command === "templates") templates();
else if (command === "help") {
  say("node cli.js            Run the scripted 48-hour demo");
  say("node cli.js templates  List the SMS templates");
  say("node server.js         Open the clickable board");
} else {
  say(`Unknown command: ${command}`);
  say("Try: node cli.js help");
  process.exitCode = 1;
}
