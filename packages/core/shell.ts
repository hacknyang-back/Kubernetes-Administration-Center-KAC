// Commands that KAC shows are copied into a terminal. RBAC object names may hold spaces, ';' or '$(…)' (only '/' and '%' are refused:
// https://kubernetes.io/docs/concepts/overview/working-with-objects/names/#path-segment-names), so whatever a shell would read is quoted.
/** One word of a shell command. Quotes everything but characters known to be harmless. */
export const sh = (v: unknown) => { const x = String(v); return /^[\w@%+=:,./-]+$/.test(x) ? x : `'${x.replaceAll("'", `'\\''`)}'`; };
