import { readFileSync } from 'node:fs'

/** Inline the text exactly once, so a Git subject cannot become markup, a script, or a replacement pattern.
 * @param {Awaited<ReturnType<typeof import('./history.js').analyze>> & {explorer?:unknown}} data
 */
export function render(data) {
  /** @param {string} file */
  const local = (file) => readFileSync(new URL('../web/' + file, import.meta.url), 'utf8')
  const d3 = import.meta.resolve('d3')
  const license = readFileSync(new URL('../LICENSE', d3), 'utf8')
  const library = readFileSync(new URL('../dist/d3.min.js', d3), 'utf8')
  /** @type {Record<string,string>} */
  const blocks = {
    style: local('style.css') + local('code.css'),
    code: local('code.js'),
    graph: local('graph.js'),
    selection: local('selection.js'),
    app: local('app.js'),
    d3: '/*!\n' + license + '*/\n' + library,
    data: JSON.stringify(data).replaceAll('<', '\\u003c'),
  }
  return local('index.html').replace(
    /@@(style|selection|graph|app|code|d3|data)@@/g,
    (_, key) => blocks[key],
  )
}
