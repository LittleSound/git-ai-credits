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

/** A review on a change gives no evidence that the reviewer wrote its lines. */
export function implementationLines(rows) {
  return rows.reduce(
    (total, row) =>
      row.p.some((p) => p[2].includes('write') || p[2].includes('fix')) ? total + row.l : total,
    0,
  )
}
