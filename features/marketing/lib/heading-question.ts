/**
 * What a spreadsheet column's heading asks about marketing email, and what a
 * yes under it means. "Email opt-in" and "Email opt-out" are one word apart
 * and mean the opposite, and a form's export uses its whole question as the
 * heading ("Join our list? (No spam, ever)"). So the direction comes from the
 * question alone, and when it isn't certain the answer is UNCLEAR: nobody is
 * added or unsubscribed on a guess. Pure and browser-safe; file-answers.ts
 * reads the cells.
 */

/** "UNSUB_TIME", "emailOptOut", "E-mail Status" and "Don't email" as plain lowercase words. */
export const headingWords = (heading: string) =>
  heading
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[\s_\p{Pd}]+/gu, " ")
    .trim()
    .toLowerCase()
    .replace(/\be mail/g, "email")
    .replace(/\bdont\b/g, "do not")
    .replace(/\bcannot\b/g, "can not")
    .replace(/n['’]t\b/g, " not");

/** A link, or a waiver's photo release: it says nothing about email. */
const SOMETHING_ELSE = /\b(link|url|photos?|media|insurance)\b/;
/** Texts and calls: another agreement, unless the column is about email too ("Email and text opt-in"). */
const TEXTS_OR_CALLS = /\b(sms|texts?|phone|calls?|whatsapp|voicemail)\b/;
/** Whether these words (headingWords) are about something other than email. */
export const notAboutEmail = (words: string) =>
  SOMETHING_ELSE.test(words) || (TEXTS_OR_CALLS.test(words) && !/\bemails?\b/.test(words));

/** "Newsletter or texts?", "Offers and photos by email": about something else and email both. */
const ABOUT_BOTH = /\b(newsletters?|mailing list|email.*(offers|news)|(offers|news).*email)\b/;

/** Headed "Unsubscribed", "Opted out", "Do not contact", "DND", "Bounced": a yes, a date or a reason means out. */
const SAYS_OUT =
  /unsub|opt(ed)? ?out|do not (contact|email|mail|disturb|market)|\bno contact$|\b(dnd|dnc|bounced?|complained|clean (time|campaign))\b|suppress|spam/;
/** Headed "Subscribed", "Opted in", "Accepts email marketing": a no means out. */
const SAYS_IN =
  /subscribed|opt(ed)? ?in\b|accepts .*marketing|(email|marketing) (consent|permission)|newsletter/;
/**
 * Headed "Emails", "Mailing list", "Offers", "Hear from us?": it may ask
 * whether they want email, or be something else ("Email type"). Only its
 * cells tell.
 */
const ABOUT_EMAIL =
  /\b(emails?|emailed|marketing|promos?|promotions?|promotional|offers?|mailing list|news|subscribers?|subscribe|subscription|hear from (us|kos)|(stay|keep) in touch|(keep me|stay) (updated|posted|informed))\b/;
/** With one of these it's a question for sure: "Receive emails?", "OK to email", "Email Marketing". */
const ASKS =
  /\b(receive|want|like|sign ?(me )?up|join|agree|send me|accepts?|allow(ed)?|ok|okay|may we|can we|interested)\b/;
const NAMED_FOR_IT = /\b(email marketing|(marketing|promotional) emails?|preferences?)\b/;
/** A yes or a no about the address or an email KOS sent, not about what they want. */
const A_FACT =
  /\b(verified|valid|validated|confirmed|sent|opened|clicked|delivered|received|receipts?|reminders?|invoices?|codes?|used|redeemed|applied)\b/;
/** "Opt-in date", "Consent source", "Subscribed at", "Email type", "No. of emails": when, how or how many. */
const DETAIL =
  /^(date|time|source|method|channel|type|frequency|reason|count|number|no\.?) (of|for|subscribed|opted)\b|\b(date|time|timestamp|ip|ip address|source|method|channel|type|format|frequency|reason|notes?|comments?|since|count|number|id)$|\b(subscribed|opt(ed)? ?in|signed up|joined) (at|on|by|via|from)$/;

/** What a question about email is about: the words after "no", "stop" and the like. */
const MAIL =
  "(?:emails?|emailed|mails?|mailings?|marketing|promos?|promotions?|promotional|offers?|news|newsletters?|contact(?:ed)?|subscri\\w+)";
/** "would like to", "asked to be": the start of a wish to be taken off. */
const WISH = "(?:\\b(?:like|wants?|wish(?:es)?|asked|request(?:s|ed)?|please) (?:to )?(?:be )?)?";
/** Words that turn a heading round, each with what it takes in: a yes to them means out. */
const TURNS = new RegExp(
  [
    `${WISH}unsub\\w*(?: me| us)?(?: from\\b[^,;()/|]*)?`,
    `${WISH}opt(?:ed|ing|s)?(?: me| us)? ?outs?\\b(?: (?:of|from)\\b[^,;()/|]*)?`,
    // "do not want to receive", "not subscribed", "never contact"
    "\\b(?:not|never) (?:(?:to|be|currently|like|want|wish|ever|please|us|kos|me|or|and|call|text|phone) )*" +
      "(?:contact|email|mail|disturb|market|send|receive|get|subscribe|opt(?:ed)? ?in|interested|add|include|allow|ok|consent|agree|accept|want|wish|like|sign up)\\w*",
    // "no marketing emails", "no longer wants offers", never "no more than one email a month"
    `\\bno (?:(?:more|further|longer|marketing|promotional|promo|kos|wants?|wish(?:es)?|to|receives?|interested|in|email) )*${MAIL}\\b`,
    `${WISH}\\b(?:stop|stopped|excluded?|excludes|removed?|block(?:ed)?|declined?|refused?|withdrawn?|revoked?|suppress\\w*)\\b(?: (?:sending|receiving|getting|from|me|my|all))*`,
    "\\b(?:dnd|dnc|bounced?|complained|spam|clean (?:time|campaign)|(?:black|block) ?list(?:ed)?)\\b",
    `\\b${MAIL} off\\b`,
  ].join("|"),
  "g"
);
/** Beside a word that turns it round, one of these says the opposite: "Subscribe / Unsubscribe". */
const OPPOSITE =
  /\b(subscribed?|opt(ed)? ?in|sign ?(me )?up|join|receiv\w+|want|like|send|get|keep|accepts?|agree|yes)\b/;
/** A no that TURNS couldn't place: "not required", "no more than one email a month", "Tick if not". */
const LOOSE_NO = /\b(no|not|non|never|unless|except|without|inactive|former)\b/;
/** What stands where TURNS found something. */
const TURNED = "~";
/** It only says that people can leave, or how: "You may opt out", "To unsubscribe, email us". */
const HOW_TO_LEAVE = /\b(can|may|could|until|to) (\w+ )?~/;
/**
 * A heading that explains its answers or its tick box can't be read by its
 * words: "No = unsubscribed", "Yes means no emails", "Untick to stop",
 * "Reply STOP".
 */
const EXPLAINS =
  /=|\b(yes|y)\b.*\b(no|n)\b|\b(no|n)\b.*\b(yes|y)\b|\b(un ?(tick|check|select)\w*|leave|blank|empty|reply)\b/;
/** "Email in/out", "EMAIL_IN_OUT", "News: in or out?", "Opt out/in": its cells say which, a yes could be either. */
const IN_OR_OUT = /\bin ?([/|\\&+]|or|and)? ?out\b|\bout ?([/|\\&+]|or|and) ?in\b/;
/** What may stand beside a bare "In/Out" that is still about the list. "Check in/out" is about a trip. */
const ONLY_THE_LIST = /^([^\p{L}\p{N}]|\b(list|mail|mailing|contact|status)\b)*$/u;
const onlyInOrOut = (words: string) =>
  IN_OR_OUT.test(words) && ONLY_THE_LIST.test(words.replace(IN_OR_OUT, " "));

/** What a form promises beside its question: it isn't part of it. */
const PROMISES = new RegExp(
  [
    // "you can opt out at any time", "unsubscribe with one click"
    "(?:\\b(?:you|i|we|they) )?(?:\\b(?:can|may|could) )?(?:\\b(?:always|also|still|easily) )?\\b(?:unsubscribe|opt out|cancel|stop|leave|withdraw|change your mind)\\b[^,;.?!()]{0,40}?\\b(?:any ?time|any ?point|any ?moment|whenever|(?:one|a) click)\\b",
    "\\bno (?:spam|obligations?|strings|commitments?|catch|charge|cost|fees?|pressure|purchase)\\b[^,;.?!()]*",
    "\\b(?:never|not) (?:ever )?(?:(?:spam|share|sell|rent|disclose|swap|trade)|(?:give|pass) (?:your|it|them|this|on|out|away))\\b[^,;.?!()]*",
    "\\bnot (?:required|mandatory|obligatory|compulsory|necessary)\\b",
  ].join("|"),
  "g"
);

/** Answers a heading may offer, and the ones that are a yes and its no. */
const ANSWER =
  "(?:not sure|n\\/a|na|yes|no|y|n|true|false|t|f|1|0|always|never|maybe|unknown|unsure|on|off|please|thanks|thank you)";
const PAIRS = [
  ["yes", "no"],
  ["y", "n"],
  ["true", "false"],
  ["t", "f"],
  ["1", "0"],
  ["always", "never"],
  ["on", "off"],
];
/** "(Yes/No)", "[No | Yes]", "Y or N", "yes=1 no=0", "Yes please / No thanks", in any order. */
const OFFERED = new RegExp(
  `\\b${ANSWER}\\b(?:(?:[\\s,;:=/\\\\|()[\\]&+.]|\\b(?:or|and)\\b)+${ANSWER}\\b)+`,
  "g"
);
/** "yes=0 no=1": the numbers mean the opposite of what they usually do. */
const BACKWARDS =
  /\b(yes|y|true) ?[=:] ?0\b|\b0 ?[=:] ?(yes|y|true)\b|\b(no|n|false) ?[=:] ?1\b|\b1 ?[=:] ?(no|n|false)\b/;

/** The words without the answers they offer: "no" would turn the question round. */
const withoutAnswers = (words: string) =>
  words.replace(OFFERED, (run: string, at: number) => {
    const offered = run.split(/[^a-z0-9]+/);
    const both = PAIRS.some(([yes, no]) => offered.includes(yes) && offered.includes(no));
    // "Yes, no emails please": that no belongs to what comes after it.
    const goesOn =
      /[a-z0-9][\s,]+(no|never)$/.test(run.replace(/\bor (?=no$)/, "/")) &&
      /^\s+[a-z]/.test(words.slice(at + run.length));
    return both && !goesOn && !BACKWARDS.test(run) ? " " : run;
  });

const mentionsEmail = (words: string) =>
  !notAboutEmail(words) &&
  (SAYS_OUT.test(words) || SAYS_IN.test(words) || ABOUT_EMAIL.test(words) || onlyInOrOut(words));

/** Something to tick, after the question: it may say that a tick means no. */
const TO_TICK = /\b(tick|check|select|choose|click|mark|leave|box)\b/;

/**
 * The part of a heading that asks: the question about email when it has one,
 * without what the form promises beside it and the answers it offers.
 */
function askedWords(heading: string): string {
  const all = headingWords(heading);
  const bare = withoutAnswers(all.replace(PROMISES, " "));
  // "No spam emails" is all promise by its words, but it may be the question.
  const words = mentionsEmail(bare) ? bare : all;
  const parts = words.match(/.+?[.?!]+(?=[\s()]|$)|.+$/g) ?? [];
  const at = parts.findIndex((part) => /\?[?!.]*$/.test(part) && mentionsEmail(part));
  const asked = at < 0 || TO_TICK.test(parts.slice(at + 1).join(" ")) ? words : parts[at];
  return asked
    .replace(/[^\p{L}\p{N}=]+$/u, "")
    .replace(/\s+/g, " ")
    .trim();
}

export interface HeadingQuestion {
  /** What a yes under it means: out, in, or UNCLEAR when it could be either. */
  yes: "OUT" | "IN" | "UNCLEAR";
  /** Headed "Unsubscribed" or "Do not contact": a date or a reason in it is a yes too. */
  takesReasons: boolean;
  /** Headed "Opt-in date" or "Consent source": it says when or how they agreed, so any text in it is a yes. */
  tellsWhen: boolean;
  /** It asks this for sure ("Subscribed", "Receive emails?"). "Emails" and "News" may be something else. */
  sure: boolean;
  /** It has a word for out ("Unsubscribe list: in/out", "Former subscribers"): "in" may be in that, or on the list. */
  turned: boolean;
  /** It has no word for it but "email", like a column of addresses. */
  onlyEmail: boolean;
}

/** What a heading asks about marketing email, or null when it asks nothing of the kind. */
export function questionOf(heading: string): HeadingQuestion | null {
  const h = askedWords(heading);
  if (notAboutEmail(h)) {
    // Whose yes or no it is, the email's or the other's, can't be told.
    return ABOUT_BOTH.test(h)
      ? {
          yes: "UNCLEAR",
          takesReasons: false,
          tellsWhen: false,
          sure: IN_OR_OUT.test(h),
          turned: false,
          onlyEmail: false,
        }
      : null;
  }
  const saysOut = SAYS_OUT.test(h);
  const saysIn = SAYS_IN.test(h);
  const asks = ASKS.test(h);
  const detail = DETAIL.test(h) && !asks;
  const inOrOut = IN_OR_OUT.test(h);
  const about = inOrOut
    ? ABOUT_EMAIL.test(h) || onlyInOrOut(h)
    : ABOUT_EMAIL.test(h) && !detail && (asks || !A_FACT.test(h));
  if (!saysOut && !saysIn && !about) return null;

  const rest = h.replace(TURNS, ` ${TURNED} `).replace(/\s+/g, " ");
  const turned = rest.includes(TURNED);
  const looseNo = LOOSE_NO.test(rest);
  const unclear =
    inOrOut ||
    EXPLAINS.test(h) ||
    looseNo ||
    (turned ? OPPOSITE.test(rest) || HOW_TO_LEAVE.test(rest) : saysOut);
  const yes = unclear ? "UNCLEAR" : turned ? "OUT" : "IN";
  const tellsWhen = detail && yes === "IN";
  return {
    yes,
    takesReasons: saysOut && yes === "OUT",
    tellsWhen,
    sure:
      !tellsWhen &&
      (saysOut || saysIn || (about && (asks || turned || inOrOut || NAMED_FOR_IT.test(h)))),
    turned: turned || looseNo,
    onlyEmail:
      !saysOut &&
      !saysIn &&
      !asks &&
      !inOrOut &&
      !ABOUT_EMAIL.test(h.replace(/\bemail(s|ed)?\b/g, " ")),
  };
}
