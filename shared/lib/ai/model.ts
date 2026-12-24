/** The Claude model behind Idea Studio and the KOS Agent. It needs the account to keep data for 30 days. */
export const CLAUDE_MODEL = "claude-opus-5-6";

/** What CLAUDE_MODEL becomes if the account can't use it. */
export const BACKUP_MODEL = "claude-opus-5-5";

/** Whether the AI is set up here at all. */
export const aiReady = (): boolean => Boolean(process.env.ANTHROPIC_API_KEY);
