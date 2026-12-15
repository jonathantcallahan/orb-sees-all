/**
 * What changed in each version, newest first, for Settings > Release notes. Add an entry here with
 * each release (`pnpm release` publishes whatever is committed).
 */
export interface ReleaseNote {
  version: string;
  /** YYYY-MM-DD */
  date: string;
  notes: string[];
}

export const RELEASE_NOTES: ReleaseNote[] = [
  {
    version: "0.9.0",
    date: "2026-12-15",
    notes: [
      "Demian is now Mochi. Your tasks, settings and connections carry over. On a Mac that updates from 0.8.0, the app keeps its old name in Applications: with Mochi closed, you can rename Demian to Mochi there.",
      "Today's tasks go on the calendar around your meetings, each for its time estimate (half an hour without one), which you can pick from its card. Time before a meeting that's too short for a task shows as a dead zone, for messages and planning, and a task you finish keeps its block.",
      "Today holds what fits in the day, and the rest goes to Tomorrow's tasks (Monday's from Friday to Sunday). After Today's title, a small badge says how long its tasks run past 5 PM.",
      "The pomodoro timer sizes its focus sessions for the task you're focusing on and puts its breaks on the calendar. Current focus, above the calendar, shows what's on now, with a countdown and the timer's controls. The timer pauses itself through meetings and dead zones, so they don't count as focus, and starts each day afresh.",
      "Focus mode fills the window with the timer, the task and its focus dots. Lost focus keeps a tally of its own after the tasks you've finished today.",
      "Click the orb to float it alone on the desktop, with Current focus beside it. Click it again to bring Mochi back.",
      "Ambient sound, from the badge at the bottom right or in Settings: looping recordings of the ocean, wind, a fireplace, a café or an airplane cabin, or white, pink or brown noise, with binaural beats under it if you like.",
      "The Epics area is now called Sprint. Its Names view groups the epics by who has each. Open an issue's details from its name to change its status or chat about it, and add an opportunity to the sprint from its details.",
      "Backlog, Insights and Dashboard are new areas, off until you turn them on in Settings › Features, where every area but Updates and Tasks is now under Danger zone (the areas you had stay on). Backlog keeps product opportunities to score and review, each with a chat that fills in its fields and links the insights about it. N adds one, and a task's chat can send its task there. Insights keeps what users said and what the numbers show. Dashboard charts your numbers by week.",
      "Share the backlog, in Settings: Mochi adds suggestions a Slack form posts to a channel as Not reviewed, and can publish a read-only page of the backlog with a publish script of your own.",
      "Chats: Claude's mark after a chat's title opens it in Claude Code, under the name Mochi gives it. Chats know the repositories of their projects' pull requests, and can hand over edits to a Google Doc as suggestions. Claude's replies are set in Atkinson Hyperlegible Next.",
      "When one of Claude's connectors is signed out, Mochi says so at the bottom left, and the next refresh reads what was missed. A signed-out Google Calendar no longer clears today's meetings.",
      "Security: changes a #mochi message asks for to Jira, the backlog or what every chat is told wait for your OK. Chats can use only connector tools and read-only tools, and each of Mochi's windows can use only what it needs.",
    ],
  },
  {
    version: "0.8.0",
    date: "2026-11-25",
    notes: [
      "Epics: a new area for one Jira project's current or upcoming sprint, by epic. A burndown in tickets or T-shirt points, who has the sprint's issues and who has too much, and each epic's issues with who has them and what they're under. Type the project's key the first time you open it. It's on wherever Jira is set up, and Settings turns it off.",
      "Chat about the sprint, an epic or a person's work from the Epics area. Chats can now change an existing Jira issue: its status, who has it, its due date, summary, priority, epic or sprint, or add a comment. Each change is a card you apply.",
      "Settings › Jira connects Demian to Jira directly, with your site, email and an API token kept in the Keychain (Credential Manager on Windows). Then the Epics area reads Jira in a moment, without a Claude run, and the changes you apply are made the same way.",
      "Mark the Daily briefing as read. Once it's read, every update is read and the inbox is empty, a public-domain painting from the Cleveland Museum of Art hangs across Updates, a new one each day. Point at it for the museum's words about it.",
      "A tally after the Tasks title of the tasks you've finished today.",
      "Links to Jira issues show the issue's type (epic, story, task, bug) before them, wherever Demian knows it.",
      "Fix: middle-clicking a link no longer opens it inside the app, with no way back. It opens in your browser.",
    ],
  },
  {
    version: "0.7.3",
    date: "2026-11-24",
    notes: [
      "Fix: after an update, the Dock and the app switcher show Demian's round icon again, not the older one it had before.",
    ],
  },
  {
    version: "0.7.2",
    date: "2026-11-24",
    notes: [
      "On a Mac, Demian now remembers your answers when macOS asks to let it into a folder or control Spotify and Music, from one update to the next. This update asks once more; after that, your answers stick.",
      "Chats no longer search your whole home folder or folders like Documents, Downloads, Music and Photos, and no longer start apps like Chrome, which set off those macOS prompts. They look in a specific folder, or ask you where a file is.",
    ],
  },
  {
    version: "0.7.1",
    date: "2026-11-23",
    notes: [
      "Create as draft, beside Send when you review a Slack message: it's saved in your Slack drafts, in that conversation, for you to send from Slack.",
      "A task you finish stays in Today until you move it out, including ones carried over from earlier days and finished meeting prep. Refreshes no longer bring finished tasks back as open.",
      "Blocked keeps its color when you're not pointing at the card, and stays in the title row, like Working and Human.",
      "In a project's details, Work's heading shows full screen and the requirements bar on one line. The issue list is headed Jira Issues, and every epic starts closed.",
      "Restarting a pomodoro series clears its focus time from the calendar. Restarting the timer clears only the part done of the block it starts over.",
      "Fixes: reading your Demian DM no longer keeps asking Claude when it couldn't read it. Messages to a thread no longer say \"the thread in thread in\". Faces that overlap show their initials centered.",
    ],
  },
  {
    version: "0.7.0",
    date: "2026-11-20",
    notes: [
      "Turn each area beside the calendar on or off in Settings: Updates, Tasks, Projects and Watched topics. What an area holds is kept while it's off. Watched topics now starts off, so turn it on in Settings to see your topics again.",
      "Projects needs Jira and GitHub. If either isn't connected when you update, Projects is turned off and your projects are kept; turn it on in Settings once both are set up.",
      "Projects no longer need a Slack channel: a project can come from its Jira epics, and you link and unlink epics the way you do channels. Finding projects also suggests them from your open epics.",
      "A project's record: what it's for, its people and their roles, its status, and Work, which shows its epics with their stories and tasks, each requirement under the issue that delivers it, and the pull requests and branches tied to its tickets. Full screen adds a timeline, dependencies and changes to apply in Jira. The ship date comes from the epics, the requirements doc or the channels, and you can correct it.",
      "Chat about a project under its details and apply the changes it proposes. Draft a TDD from a project's epics, channels and docs, in its own chat before the doc is created.",
      "Project cards fit on one line: the name, due date and status, with the priority and your role when you point at the card. Click the priority to set it. Type and Role filters are under More filters.",
      "A project with no requirements doc says so, with Link a doc and Draft a TDD. A person's card shows their title under their name, and what they're working on below.",
      "Messages that only need a reply go to the inbox again, instead of your task list.",
      "The Why? after a change opens right under the cursor, ready to type in. Space dismisses it and L asks less often.",
      "Working and Human badges keep their color when you're not pointing at the card. Chats ask before using a tool that auto mode handed back.",
    ],
  },
  {
    version: "0.6.14",
    date: "2026-11-12",
    notes: [
      "A pomodoro timer above the calendar, turned on in Settings: focus sessions with a break after each (25 and 5 minutes unless you change them), and a square for the four sessions of a series. The current block shows on the calendar. Pause, Stop, Restart timer and Restart series; a paused block leaves the calendar until you carry on.",
      "Drag a task from Today into the pomodoro's slot to show what you're focusing on, and drag it back out when you're done.",
      "The song playing on your Mac shows at the bottom right, from TIDAL, Spotify, Music or any other player: the player's icon (click it to open the player), the artist and title, how far in it is, and previous, play/pause and next. Not on Windows.",
      "A Refresh menu in the bottom bar refreshes everything, or just the calendar, tasks, daily briefing or watched topics.",
      "Connect a Claude session to a task from the card's Claude menu, or open the task in Claude. Each refresh connects your recent sessions to the tasks they're the work of, or makes tasks for unfinished work, and the card says so, with Disconnect or Not a task.",
      "Task chats change their own task as they work: its title, description and project, its links, and notes on what they've found that they read again each turn, while the description stays about what the task is. They can also search the web, and use Amplitude however you've connected it.",
      "A message, doc, event or ticket ready for you to review says what it is above its title (\"Ready to file a Jira ticket\"), with its buttons in a row below.",
      "Move to inbox on updates. Only project cards are outlined when selected. Badges lose their tooltips, except Recommended, and setting a status clears Human. Opening another task closes the open chat.",
      "Fixes: long descriptions running out of their card, and \"due\" and \"created\" in lowercase.",
    ],
  },
  {
    version: "0.6.13",
    date: "2026-11-09",
    notes: [
      "A green dot beside a task, project or watched topic means Demian found something new about it since you last opened it: a new source, a refreshed description or double check, a status change or new updates.",
      "Set or take off a task's due date from its open card. Add due date is always there, and the date you pick stays through refreshes.",
      "Working and Human badges stay in a task's title row, even on a folded card.",
      "Dragging a task into Today makes room for it as the other cards move aside.",
      "What was sent or made for a plan step shows as small icons right after the step. Hover one for its title, click it to open it.",
      "Task chats can send one message to several people as a group DM.",
      "Demian won't send a message when it's unclear where it goes, or when it goes somewhere other than the card says. The card says why, and Ask to fix has the chat hand it over again.",
      "When Jira won't let you file in a project, Demian says so plainly instead of passing on Jira's error, and the chat warns you before handing over a ticket for a project you've never filed in.",
    ],
  },
  {
    version: "0.6.12",
    date: "2026-11-05",
    notes: [
      "The daily briefing is a short update in a few paragraphs, like a staffer catching you between meetings: what moved on your key projects, the tasks only you can move, and new messages from the people who matter.",
      "Demian reads your Granola meeting notes for project updates and watched topics, once Granola is connected.",
      "Task chats: while Claude works, Stop takes the send button's place and what it's doing shows in the reply box. Opening a chat no longer starts anything; your first message does. Edits to a drafted message, doc, event or ticket are kept until you send it, even if you close the chat or quit. Messages drafted as a DM to someone now send.",
      "Task cards: a task Claude is working on says Working. The plan stays open, with a spinner beside its heading while it's written, and its steps are short enough for one line. Task investigation sits under the plan, starts folded and gives its verdict in gray. Every task has Double check, and links sit under a line at the bottom.",
      "Claude's runs in Demian can only use what each one needs, and never post, send or change anything unless that's its job. A run that stalls or runs too long stops on its own, and quitting Demian stops them all.",
      "Setup has Check again on the install and sign-in steps, goes straight on once your tools are connected, and on Windows adds Claude Code to your PATH when its installer leaves it off.",
      "Softer calendar event borders, and no tooltips on task titles, Blocking badges or spinners.",
      "Fixes: badges cut off at the bottom, the task spinner sitting off-center, and the updated time showing in larger text.",
    ],
  },
  {
    version: "0.6.11",
    date: "2026-11-05",
    notes: [
      "Every task has Open in chat, planned or not, all yours or not. The chat talks the plan through with you before it starts; on a task with no plan yet it asks whether you'd like one.",
      "Plan steps follow the chat and keep their states when the plan is restated, and a task is done only when every step is.",
      "A task's chat can rename the task, change its description or move it to another project, as cards you apply. Chats also hand Jira tickets to Demian to review and file, and ask for the code folders they need.",
      "The Demian chat trusts the task you mean, and can rename, re-plan and move tasks.",
      "Task cards are simpler: the full description, the Plan box with Open in chat, Links and Open in Claude under it, Double check as ↻ in the header, and the time estimate always first. The task whose chat is open is outlined.",
      "Merged notes have Undo merge and a button to hide them. Project details stay gray until you hover them.",
      "Fixes: the focus ring staying on priority and status badges after picking from them with the mouse.",
    ],
  },
  {
    version: "0.6.10",
    date: "2026-11-04",
    notes: [
      "Watched topics, in a tab of their own: tell Demian what to keep an eye on, and what to do if something happens or doesn't happen by a date. It checks each topic every refresh, keeps a list of updates with their sources, and offers Create and open task when an action is ready. Discuss a topic to change its actions, or hover it and click ↻ to check just that one.",
      "Messages you send yourself in Slack with #demian can do anything the Demian chat can: add a task, watch a topic, create or change a project, add context to a project or task. Demian replies in the message's thread with what it did. It's off until you turn it on in Settings, and checks every 5 minutes.",
      "Tasks that are the same work are merged into one, after each refresh and when you add a task. A merged task says what was merged into it, and Separate undoes it.",
      "Task titles stay short, with the detail in the description; long titles you wrote are shortened once, keeping your text as the brief.",
      "A blocked step marks its task blocked. Meeting prep is its own source in the task filters. Times show only for today; earlier days show just the day.",
      "Settings explains each option in a tooltip.",
      "Fixes: the bottom border of calendar events, and the calendar scrolling away from now early in the morning.",
    ],
  },
  {
    version: "0.6.9",
    date: "2026-11-03",
    notes: [
      "Plan steps show in full, and your own steps have an orange circle.",
      "A Draft response chat that's also a task now follows the task's steps and ticks them off.",
      "The Demian chat can add a task straight into Today, with its status and priority.",
      "Priority badges look the same weight until you hover a card.",
      "Fixes: All tasks coming back after a task finishes in its chat, and the Demian chat missing tasks you just added.",
    ],
  },
  {
    version: "0.6.8",
    date: "2026-11-03",
    notes: ["Settings shows everything Demian has learned in one list: what you told the chat and the lessons from your corrections."],
  },
  {
    version: "0.6.7",
    date: "2026-11-03",
    notes: [
      "A simpler layout: the detail view is the only view, with the calendar's times in the rail, a calendar that scrolls on its own and drifts back to now, and Ephedra as the default orb.",
      "Setup walks you through every step, with one-click and copy-paste options for installing Claude Code, signing in and connecting tools, and notices on its own when each is done.",
      "Tasks you type as a detailed note get a short title, with your note kept for planning. Time estimates count only your own hands-on time.",
      "A task's chat opens beside it in place of All tasks. Tasks that need you show a Human status, and Open in chat is always there.",
      "The Demian chat can set a project's status, mark or double check its items and unlink channels. Applied learnings move to Settings.",
      "Claude can read Zoom meetings and Amplitude.",
      "Ask why after a change can be dismissed, asked less often, or set in Settings.",
      "Ephedra ripples when you finish a task. Everything loading shows its steps at the bottom of the window.",
      "Fixes: lost task notes, chat panes left blank, double-created tasks, group DMs shown as channels and duplicated decisions.",
    ],
  },
  {
    version: "0.6.6",
    date: "2026-11-02",
    notes: [
      "Talking with Claude about a task shows the plan's steps beside the chat, with links to what each step sent or created, and stays open until you close it.",
      "Claude can read your code (your own clones, found automatically, or the project's GitHub repos), Claude Docs, and Google Docs, Sheets and Slides.",
      "Claude can create Google Docs and calendar invites for you to review, finding a time that's free for everyone invited.",
      "Claude looks things up before asking people, checks what it's told before agreeing, and has good habits for plans and messages built in.",
      "Epics in Project details open to show their issues and who each is assigned to.",
      "A task marks itself done when its last step is done, and All tasks stays sorted by priority.",
      "Three new orbs: Penelope (frosted glass with soft color), Edith (an opal sealed in cut glass) and Ephedra (an aura). Roth and Ophelia are set aside for now.",
      "Fixes: the chat's cursor and message order, stuck Thinking and blank chats, folder-access prompts on every launch, and messages that now say which channel or DM they go to.",
    ],
  },
  {
    version: "0.6.5",
    date: "2026-11-02",
    notes: [
      "Project context: how Demian understands each project, as entries you can reword, remove and add to. Open it from Project details.",
      "Ask the chat about your tasks: it finds them and can move one into Today's tasks, mark it done or set its priority.",
      "⌘N jumps to Add a task; ⌘D opens the chat.",
      "Demian keeps its picture of your role up to date in the background.",
    ],
  },
  {
    version: "0.6.4",
    date: "2026-11-02",
    notes: [
      "Meeting prep shows up as tasks in Today's tasks.",
      "Active work on a project can be double checked and marked done, like blockers.",
      "Calendar polish: even spacing, and finer lines for maybe meetings.",
    ],
  },
  {
    version: "0.6.3",
    date: "2026-11-02",
    notes: ["Fixes setup and refreshes missing Slack, Gmail and Calendar with the latest Claude Code."],
  },
  {
    version: "0.6.2",
    date: "2026-11-02",
    notes: ["Onboarding walks you through installing Claude Code, signing in and connecting your tools."],
  },
  {
    version: "0.6.0",
    date: "2026-11-02",
    notes: [
      "Demian learns from your corrections: what you change, and why, shapes later refreshes, plans and messages.",
      "The Demian chat, for fixing what Demian has wrong or missing.",
      "Meeting prep lives in each meeting's card on the calendar.",
      "Windows fixes.",
    ],
  },
  {
    version: "0.5.0",
    date: "2026-10-31",
    notes: ["A new onboarding that sets you up and learns your role."],
  },
];
