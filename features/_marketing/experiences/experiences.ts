import type { ExperienceSlug } from "@/features/inquiries/inquiry.validation";

/** The page's own question on its request form: one choice, or several (`many`). */
export interface ExperiencePick {
  label: string;
  options: readonly string[];
  many?: boolean;
}

export interface Experience {
  slug: ExperienceSlug;
  /** Its name in links, and the gold line over the statement. */
  name: string;
  /** The hero statement, a short sentence. */
  title: string;
  /** One line under its photo on the experiences page. */
  line: string;
  /** Two sentences opening the page. */
  lede: string;
  image: string;
  alt: string;
  /** Which part of the photo stays in frame (CSS object-position). */
  focus: string;
  /** What the day is like, as hairline rows. */
  rows: { title: string; text: string }[];
  form: {
    title: string;
    pick?: ExperiencePick;
    /** What the last box is for. */
    notes: string;
  };
}

/**
 * The experience pages (/experiences/[slug]), in the order they're listed.
 * Each says what the day is and asks for a request; what a page promises is
 * only what every charter includes (the FAQ page's answers), since boats differ.
 */
export const EXPERIENCES: Experience[] = [
  {
    slug: "sand-bar",
    name: "Sandbar days",
    title: "Anchor down and stay a while.",
    line: "Waist-deep water, music on, nowhere to be.",
    lede: "The captain drops anchor in waist-deep water, the music goes on and nobody watches the clock. Tell us your date and your group, and we'll come back with boats that fit.",
    image: "/images/home/experience-sandbar.jpg",
    alt: "Boats anchored off a white sand beach in turquoise water, seen from above",
    focus: "40% 50%",
    rows: [
      {
        title: "Where",
        text: "Haulover and Nixon are the Miami favorites. Tell us where you're staying and we'll plan around the sandbar closest to you.",
      },
      {
        title: "The day",
        text: "The ride out, a long swim at anchor and the ride back. Half a day is enough, and a full day is better.",
      },
      {
        title: "On board",
        text: "The boat, captain and crew selection, ice and water come with every charter. Ask us about floats, paddleboards and catering.",
      },
    ],
    form: {
      title: "Plan a sandbar day",
      notes: "Where you're staying, the occasion, anything you'd like on board",
    },
  },
  {
    slug: "watersports",
    name: "Watersports",
    title: "A faster day on the water.",
    line: "Jet skis, tubing, wakeboards and paddleboards.",
    lede: "Jet skis, tubing, wakeboards, snorkeling and paddleboards. Tell us what the group wants to do, and we'll come back with boats set up for it.",
    image: "/images/home/experience-watersports.jpg",
    alt: "A rider throwing up spray on a jet ski off a green coast",
    focus: "38% 60%",
    rows: [
      {
        title: "Pick what you want",
        text: "Choose the activities on the form. Boats differ in what they carry and what can be added, so we quote the ones that fit.",
      },
      {
        title: "All levels",
        text: "A first time on a jet ski or a wakeboard is fine. Tell us who is new to it and we'll plan the day around them.",
      },
      {
        title: "Safety",
        text: "Every boat is Coast Guard compliant and carries the safety equipment for your whole group.",
      },
    ],
    form: {
      title: "Plan a watersports day",
      pick: {
        label: "Activities",
        options: ["Jet skis", "Tubing", "Wakeboarding", "Snorkeling", "Paddleboards"],
        many: true,
      },
      notes: "Ages, experience, anything else you'd like to do",
    },
  },
  {
    slug: "sunset-cruises",
    name: "Sunset cruises",
    title: "Golden hour, from the bow.",
    line: "Leave in the afternoon, come back under the lights.",
    lede: "Leave the dock late in the afternoon, watch the skyline turn gold and come back under the lights. Tell us the evening you have in mind, and we'll come back with boats that fit.",
    image: "/images/home/experience-sunset.jpg",
    alt: "A boat heading out across the water under a blazing orange sunset",
    focus: "50% 55%",
    rows: [
      {
        title: "Timing",
        text: "We set the start from the sunset on your date, so you are on the water for the best of it.",
      },
      {
        title: "The evening",
        text: "A slow cruise past the skyline, a stop at anchor if you'd like one, and back at the dock after dark.",
      },
      {
        title: "An occasion",
        text: "A proposal, an anniversary or a birthday? Say so on the form and we'll help with the details.",
      },
    ],
    form: {
      title: "Plan a sunset cruise",
      notes: "The occasion, where you're staying, anything you'd like on board",
    },
  },
  {
    slug: "special-events",
    name: "Special events",
    title: "Celebrate on the water.",
    line: "Birthdays, bachelorettes, client days and weddings.",
    lede: "Birthdays, bachelorettes, client days, anniversaries and weddings. Tell us the occasion and the head count, and we'll come back with boats that suit it.",
    image: "/images/home/experience-events.jpg",
    alt: "Friends on deck raising their glasses together",
    focus: "50% 50%",
    rows: [
      {
        title: "Your group",
        text: "Most charters carry up to 13 guests. For more, we book a larger boat or tie two together at anchor.",
      },
      {
        title: "Food and drinks",
        text: "We arrange catering through our partners, from snacks and drinks to a full dinner. Tell us what you have in mind.",
      },
      {
        title: "Planning ahead",
        text: "Two to three weeks ahead is best in peak season. We can often fit a last-minute date.",
      },
    ],
    form: {
      title: "Plan an event",
      pick: {
        label: "Occasion",
        options: [
          "Birthday",
          "Bachelorette party",
          "Bachelor party",
          "Corporate event",
          "Anniversary",
          "Wedding",
          "Other",
        ],
      },
      notes: "Catering, decorations, timing, anything else we should know",
    },
  },
  {
    slug: "fishing",
    name: "Fishing charters",
    title: "A day chasing fish.",
    line: "Close to shore or offshore, half day or full.",
    lede: "Close to shore or out in deep water, half a day or a full one. Tell us what you'd like to catch and who is coming, and we'll match the boat and the captain.",
    image: "/images/experiences/fish3.jpg",
    alt: "Fishing rods lined along the stern of a boat running offshore, the coast behind",
    focus: "50% 50%",
    rows: [
      {
        title: "Your trip",
        text: "A half day stays closer in. A full day leaves time to run offshore and try more than one spot.",
      },
      {
        title: "Gear and licenses",
        text: "What is on board differs by boat. We confirm rods, bait and licenses with your quote.",
      },
      {
        title: "All levels",
        text: "First-timers and kids are welcome. Tell us and the captain plans the day around them.",
      },
    ],
    form: {
      title: "Plan a fishing trip",
      pick: {
        label: "Trip",
        options: ["Half day", "Full day", "Not sure yet"],
      },
      notes: "What you'd like to catch, experience, anything else",
    },
  },
  {
    slug: "term-charters",
    name: "Term charters",
    title: "Whole weeks away.",
    line: "Days or weeks aboard, in the Bahamas and beyond.",
    lede: "Several days to several weeks aboard, with a crew, in the Bahamas, the Keys and beyond. Tell us when, where and how many, and we'll build the trip with you.",
    image: "/images/home/experience-week-away.jpg",
    alt: "A yacht at anchor in turquoise water off a wooded shore",
    focus: "45% 55%",
    rows: [
      {
        title: "Where",
        text: "The Bahamas, the Florida Keys and the Caribbean are the usual choices. Ask us about anywhere else.",
      },
      {
        title: "On board",
        text: "Cabins for your group and a professional crew who run the boat, so you can do as much or as little as you like.",
      },
      {
        title: "The price",
        text: "Each term charter is quoted for its boat, its dates and its route. Give us a budget and we'll work to it.",
      },
    ],
    form: {
      title: "Plan a term charter",
      notes: "Cabins, the route, anything else we should know",
    },
  },
];

/** The term charters page's own choices. The lengths match TERM_DAYS (public-inquiry.data.ts). */
export const TERM_LENGTHS = ["3 to 6 days", "1 week", "2 weeks", "3 weeks or more", "Flexible"];
export const TERM_DESTINATIONS = [
  "Bahamas",
  "Florida Keys",
  "Caribbean",
  "Mediterranean",
  "Somewhere else",
  "Flexible",
];

/** How a request becomes a trip, the same on every page. */
export const REQUEST_STEPS = [
  {
    title: "Send your request",
    text: "The date, the group and what you have in mind. It takes a minute.",
  },
  {
    title: "We reply within 24 hours",
    text: "With boats that fit and what each one costs.",
  },
  {
    title: "Confirm your date",
    text: "Pick a boat and secure it with a deposit. We send the trip details 48 hours before.",
  },
];

/** What every charter includes and allows, from the FAQ page. */
export const CHARTER_FACTS = [
  {
    question: "What is included?",
    answer:
      "Every charter includes the boat, captain and crew selection, ice and water. The price is either all in, or plus gratuity paid to the crew directly. Each boat's page says which.",
  },
  {
    question: "How many people can come?",
    answer:
      "For most charters the Coast Guard allows up to 13 passengers. For a bigger group we book one larger boat, or two boats tied together at anchor.",
  },
  {
    question: "Can you arrange food and drinks?",
    answer:
      "Yes. We arrange catering through our preferred partners, from casual snacks and drinks to full dining.",
  },
  {
    question: "What if the weather is bad?",
    answer:
      "If the captain or the Coast Guard calls it unsafe, we reschedule your charter or refund it under our weather policy. In clouds or light rain most charters still go out.",
  },
];
