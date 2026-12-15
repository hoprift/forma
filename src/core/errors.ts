/** Structured errors shared by UI, CLI and MCP. code is stable, message is for humans. */
export type ErrorCode = "INVALID" | "NOT_FOUND" | "CONFLICT" | "BUDGET" | "UNSUPPORTED" | "INTERNAL"
export class FormaError extends Error {
    constructor(
        public code: ErrorCode,
        message: string,
        public details?: Record<string, unknown>
    ) {
        super(message)
        this.name = "FormaError"
    }
}
/** Convert anything thrown into the structured error payload returned by agents and the HTTP API. */
export function toErrorPayload(e: unknown) {
    if (e instanceof FormaError) return { error: { code: e.code, message: e.message, ...(e.details ? { details: e.details } : {}) } }
    const err = e as { name?: string; issues?: { path: PropertyKey[]; message: string }[]; message?: string }
    if (err?.name === "ZodError" && err.issues)
        return {
            error: {
                code: "INVALID" as const,
                message: "Invalid input",
                details: { issues: err.issues.slice(0, 8).map((i) => ({ path: i.path.map(String).join("."), message: i.message })) },
            },
        }
    const message = String(err?.message ?? e)
    const code = /conflict/i.test(message) ? "CONFLICT" : /unknown/i.test(message) ? "NOT_FOUND" : /budget/i.test(message) ? "BUDGET" : "INTERNAL"
    return { error: { code, message } }
}
