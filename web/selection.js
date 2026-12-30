/** A selected model can implement a change while a different one reviews it.
 * Keep each job tied to its own path until the last step of counting commits.
 */
export function roleCommits(selection, role) {
  const rows = new Set()
  for (const { r, p } of selection) {
    const credits = p ? [p] : r.p
    if (credits.some((credit) => credit[2].includes(role))) rows.add(r)
  }
  return rows
}
