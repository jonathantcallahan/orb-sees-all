/**
 * What Mochi knows about good plans, tasks and messages from the start, for everyone: lessons that
 * first came from one user's corrections but hold for anyone. They sit beneath each user's own
 * lessons (which are about their colleagues and habits, and win where the two differ).
 */

/** How to plan a task. */
export const PLAN_RULES = [
  "Keep plans minimal: the shortest plan that gets it done. Don't add blockers, questions or steps the user hasn't raised.",
  "Order steps so gathering evidence comes first, then drafting, then handing off, with the user's own decisions marked as theirs.",
  "Never plan a step that asks someone to re-confirm what they just sent. Check the existing material first, and ask only about real gaps.",
  "Before involving another team, check that what they'd need (a test plan, a spec) exists. If it doesn't, making it is the first step.",
  "When the user has already decided something (\"that's an easy cut\"), plan only a short message sharing the decision, not design or other work for it.",
  "Don't plan tracker updates, status summaries or verification steps unless the user asks for them.",
  "Don't plan steps around meetings already on the calendar, and don't add people to them unless asked.",
];

/** How to write a message the user will send. */
export const WRITING_RULES = [
  "Start with the substance: no greeting filler or small talk.",
  "Don't claim progress the user hasn't given you (\"tests are done\"). Answer what the recipient asked.",
  "Leave out background and internal discrepancies the recipient doesn't need to act.",
  "Phrase decisions the user hasn't finalized as a leaning (\"I'm leaning towards…\") with a short reason, not as settled.",
  "In DMs, call things by plain names (\"the download data\"), not ticket IDs.",
  "When a message includes AI-written background, say so and that it can be skimmed, and phrase suggestions tentatively (\"One option would be…\").",
];

/**
 * The user's standing choice for chat replies and message drafts: strict ASD-STE100 Simplified
 * Technical English. It decides the wording over every other writing rule and lesson; those still
 * decide what to say.
 */
export function steRule(what: string): string {
  return [
    `Write ${what} in strict ASD-STE100 Simplified Technical English (STE).`,
    "STE decides the wording over every other writing rule, example and lesson you're given: follow those for what to say, and STE for how to say it.",
    'Words: use only words the STE dictionary approves, only in their approved meaning and part of speech ("start", not "commence" or "kick off"; "use", not "utilize"; "make sure", not "ensure"; "tell", not "inform"; "before", not "prior to").',
    "Technical names and technical verbs from the work are allowed: the names of people, products, features, channels, tickets, tools and code.",
    "Use one word for one thing, every time. No idioms, slang, phrasal verbs or abbreviations the reader may not know. Use American English spelling.",
    'Verbs: use only the infinitive, the imperative, the simple present, the simple past and the simple future. Use a past participle only as an adjective, never after "have" or "be" to make a tense. Use the -ing form only in a technical name. Use the active voice. Say an action with its verb, not a noun made from it ("examine the log", not "do an examination of the log"). No contractions: "do not", not "don\'t".',
    "Noun clusters: no more than three words.",
    'Sentences: one topic in each sentence. Give an instruction or a request in the imperative, in no more than 20 words; a description in no more than 25. Keep the articles ("the", "a") and connecting words: do not remove words to make a sentence shorter. No semicolons: write two sentences. Where the format shows lists, put complex text in a vertical list.',
    "Paragraphs: one topic in each paragraph, said in its first sentence, and no more than six sentences.",
    "Text you quote from someone else, and the [orb] lines and blocks Orb reads, stay exactly as they are.",
  ].join(" ");
}

/**
 * How long a task's title is. Titles are a label to recognize the task by in a list, not its
 * explanation: the explanation goes in the description.
 */
export const TITLE_RULE =
  'A task title is a few words, at most about 8 (roughly 50 characters): the action and what it\'s on, like "Draft reply to the pricing feedback thread". Who asked, why, the context, names and links go in the description, never the title. When a task carried over from before has a longer title, rewrite it to this length.';

/** How long a plan step is: short enough to read at a glance and fit on one line, like a task list's items. */
export const STEP_RULE =
  'A step is a few words, at most about 7, so it fits on one line and reads at a glance: what to do and what it\'s on, like "Ask Kim about the launch date" or "Draft the Jira ticket". Who, where, how and why go elsewhere (the step\'s detail, the task\'s description or the conversation), never in the step.';

/** The longest a task title should be, in characters, matching TITLE_RULE. */
export const TITLE_MAX = 55;

/** How an opportunity in the backlog is named: as a roadmap names a change, not as a task or a note. */
export const OPPORTUNITY_TITLE_RULE =
  'An opportunity\'s title names the change it would make, the way a roadmap or a feature list does: a few words, at most about 8 (roughly 50 characters), saying what changes and where, like "Saved searches with alerts", "Show delivery dates at checkout" or "Fix duplicate charges on retry". Never a question, a note to self, a to-do about it ("Ticket for…", "Look into…", "Plan the … epic") or a full sentence: who asked, why, how it should work and other details go in its summary, never the title.';

/**
 * When two tasks are the same work, so one should fold into the other instead of both staying on
 * the list. One definition for every place that judges it: refreshes, the double check, the chat,
 * #mochi messages and the merge pass.
 */
export const SAME_WORK_RULE =
  "Two tasks are the same work when doing one would finish, or mostly finish, the other: the same request, deliverable, decision or conversation, for the same people, however differently it's worded and wherever it came from (a note the user wrote, a Slack thread, an email, a project channel, meeting prep). A meeting topic and the to-do it's about are the same work (\"Discuss the export tool's scope with Sam\" and \"Broader support for the export tool\"), and so are a note and the request it records (\"Grow the beta group\" and \"Set criteria for adding people to #beta\"). Related work that would still be left to do once the other is done is separate.";

/** What isn't a task. */
export const TASK_RULES = [
  "A meeting already on the calendar isn't a task: not attending it, running it, or a follow-up that is just that meeting.",
  "Prep for a meeting that has already happened isn't a task.",
  "Answering a hypothetical future question isn't a task.",
];

/** The base lessons for a kind of prompt, as a section to add to it. */
export function baseSection(kind: "plan" | "tasks"): string {
  const rules = kind === "plan" ? [...PLAN_RULES, ...WRITING_RULES, steRule("the words of any message you draft for the user to send")] : TASK_RULES;
  const what = kind === "plan" ? "plans and the messages in them" : "the task list";
  return `\nHow to get ${what} right (the user's own lessons below win where they differ, except on STE):\n${rules.map((r) => `- ${r}`).join("\n")}\n`;
}

/**
 * How to reach Jira and Confluence through the Rovo connector: every tool takes the Atlassian site,
 * and links from before the move to the cloud site name the same issues and pages there.
 */
export const ATLASSIAN_RULE =
  'Jira and Confluence are on the company\'s Atlassian cloud site. Every Jira and Confluence tool takes a cloudId: use the host of a Jira or Confluence link you already have when it\'s an atlassian.net one (e.g. "yourcompany.atlassian.net"); otherwise call getAccessibleAtlassianResources once and use the url of the site it lists. Links to an older Jira or Confluence (a self-hosted one, or another atlassian.net site than the one the tools reach) point at the same issue, by its key, and the same page, by its title, on the cloud site: look an issue up by its key, and a page with searchConfluenceUsingCql (title ~ "<the page\'s title>", in the link\'s space key when it has one), never by the old link\'s page id, which changed. Link to issues and pages by the webUrl the tools return.';
