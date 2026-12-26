// Reads local/cases.jsonl with the catalogue each prompt was offered, kept apart because most skills recur.
import fs from 'node:fs'
import path from 'node:path'

const json = (dir, name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'))

export function catalogues(dataDir) {
  const skills = json(dataDir, 'skills.json')
  const byId = json(dataDir, 'catalogs.json')
  return (id) => byId[id].map((skill) => skills[skill])
}

// A skill the assistant loaded because this plugin had named it says nothing about whether the plugin was right. Older
// logs name a plugin's skill by its plugin alone.
export function isCircular(c) {
  return c.label_source === 'assistant_loaded' && c.label.some((name) => name === c.plugin_suggested || name.split(':')[0] === c.plugin_suggested)
}
