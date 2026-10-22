/**
 * Transaction boundaries for data files (*.data.ts), which may not use the
 * database client: they decide what must land together, and the services
 * they call run their queries inside it. See withTransaction in ./db.
 */
export { withSavepoint, withTransaction } from "./db";
