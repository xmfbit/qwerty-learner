const fs = require('fs')
const path = require('path')
const { spawnSync } = require('child_process')

const PROJECT_ROOT = path.join(__dirname, '..')
const DEFAULT_EUDIC_DIR = path.join(process.env.HOME || '', 'Library', 'Eudb_en')
const DEFAULT_OUTPUT = path.join(PROJECT_ROOT, 'public', 'dicts', 'eudic-wordbook.json')
const DICTIONARY_RESOURCE_FILE = path.join(PROJECT_ROOT, 'src', 'resources', 'dictionary.ts')
const EXTRACT_DEFS_SCRIPT = path.join(PROJECT_ROOT, 'scripts', 'eudic_extract_defs.py')
const ZH_CACHE_FILE = path.join(PROJECT_ROOT, '.cache', 'eudic-zh-translations.json')

function parseArgs(argv) {
  const options = {
    sourceDir: DEFAULT_EUDIC_DIR,
    sourceFile: '',
    outputFile: DEFAULT_OUTPUT,
    includeDeleted: false,
  }

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--source-dir') {
      options.sourceDir = argv[i + 1]
      i += 1
    } else if (arg === '--source-file') {
      options.sourceFile = argv[i + 1]
      i += 1
    } else if (arg === '--output') {
      options.outputFile = argv[i + 1]
      i += 1
    } else if (arg === '--include-deleted') {
      options.includeDeleted = true
    }
  }

  return options
}

function decodeXml(value) {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

function parseAttributes(raw) {
  return Object.fromEntries(
    [...raw.matchAll(/([A-Za-z0-9_:-]+)="([^"]*)"/g)].map((match) => [match[1], decodeXml(match[2])]),
  )
}

function findLatestBackup(sourceDir) {
  const files = fs
    .readdirSync(sourceDir)
    .filter((fileName) => /^study_\d{8}T\d{6}\.eubak$/i.test(fileName))
    .sort()

  if (files.length === 0) {
    throw new Error(`No study_*.eubak files found in ${sourceDir}`)
  }

  return path.join(sourceDir, files[files.length - 1])
}

function formatDate(raw) {
  if (!/^\d{8}T\d{6}$/.test(raw)) {
    return ''
  }

  const year = raw.slice(0, 4)
  const month = raw.slice(4, 6)
  const day = raw.slice(6, 8)
  const hour = raw.slice(9, 11)
  const minute = raw.slice(11, 13)

  return `${year}-${month}-${day} ${hour}:${minute}`
}

function cleanAnnotation(value) {
  return value
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/#用法/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function extractAnnotations(xmlText) {
  const annotationsBlock = xmlText.match(/<Annotations>([\s\S]*?)<\/Annotations>/)
  if (!annotationsBlock) {
    return new Map()
  }

  const annotationItems = [...annotationsBlock[1].matchAll(/<CustomizeListItem\s+([^>]+?)\s*\/>/g)].map((match) => parseAttributes(match[1]))
  const annotations = new Map()

  for (const item of annotationItems) {
    const word = (item.word || '').trim()
    const annotation = cleanAnnotation(item.str1 || '')

    if (word && annotation) {
      annotations.set(word, annotation)
    }
  }

  return annotations
}

function getPythonCandidates() {
  const home = process.env.HOME || ''
  return [
    path.join(home, 'miniconda3', 'bin', 'python3'),
    '/opt/homebrew/bin/python3',
    '/usr/local/bin/python3',
    'python3',
  ]
}

function enrichDefinitions(words) {
  if (!fs.existsSync(EXTRACT_DEFS_SCRIPT)) {
    return new Map()
  }

  const targets = words.map((word) => word.name)

  for (const pythonPath of getPythonCandidates()) {
    const result = spawnSync(pythonPath, [EXTRACT_DEFS_SCRIPT], {
      input: JSON.stringify(targets),
      encoding: 'utf8',
      maxBuffer: 20 * 1024 * 1024,
    })

    if (result.error) {
      continue
    }

    if (result.status === 0 && result.stdout.trim()) {
      try {
        return new Map(Object.entries(JSON.parse(result.stdout)))
      } catch (error) {
        console.warn(`Failed to parse definition output from ${pythonPath}: ${error.message}`)
        return new Map()
      }
    }
  }

  return new Map()
}

function decodeHtml(value) {
  return value
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

function stripHtml(value) {
  return decodeHtml(value)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeTranslation(value) {
  return stripHtml(value)
    .replace(/[；;]\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function parseDictCnTranslation(htmlText) {
  const basicBlock = htmlText.match(/<div class="basic clearfix">[\s\S]*?<ul class="dict-basic-ul">([\s\S]*?)<\/ul>/i)
  if (!basicBlock) {
    return []
  }

  return [...basicBlock[1].matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)]
    .map((match) => {
      const pos = normalizeTranslation((match[1].match(/<span>([\s\S]*?)<\/span>/i) || [])[1] || '')
      const meaning = normalizeTranslation((match[1].match(/<strong>([\s\S]*?)<\/strong>/i) || [])[1] || '')
      if (!meaning) {
        return ''
      }
      return pos ? `${pos} ${meaning}` : meaning
    })
    .filter(Boolean)
}

function loadZhCache() {
  if (!fs.existsSync(ZH_CACHE_FILE)) {
    return {}
  }

  try {
    return JSON.parse(fs.readFileSync(ZH_CACHE_FILE, 'utf8'))
  } catch (error) {
    console.warn(`Failed to read ${ZH_CACHE_FILE}: ${error.message}`)
    return {}
  }
}

function saveZhCache(cache) {
  fs.mkdirSync(path.dirname(ZH_CACHE_FILE), { recursive: true })
  fs.writeFileSync(ZH_CACHE_FILE, `${JSON.stringify(cache, null, 2)}\n`)
}

async function fetchZhTranslation(word) {
  const response = await fetch(`https://dict.cn/${encodeURIComponent(word)}`, {
    headers: {
      'User-Agent': 'Mozilla/5.0',
      Accept: 'text/html,application/xhtml+xml',
    },
  })

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`)
  }

  const htmlText = await response.text()
  return parseDictCnTranslation(htmlText)
}

async function enrichChineseTranslations(words) {
  const cache = loadZhCache()
  const results = new Map()
  const pendingWords = []

  for (const word of words) {
    const cached = cache[word.name]
    if (Array.isArray(cached)) {
      results.set(word.name, cached)
    } else {
      pendingWords.push(word)
    }
  }

  const concurrency = 8
  for (let i = 0; i < pendingWords.length; i += concurrency) {
    const chunk = pendingWords.slice(i, i + concurrency)
    const chunkResults = await Promise.allSettled(
      chunk.map(async (word) => {
        const zhTranslations = await fetchZhTranslation(word.name)
        return [word.name, zhTranslations]
      }),
    )

    chunkResults.forEach((result, index) => {
      const wordName = chunk[index].name
      if (result.status === 'fulfilled') {
        const [, zhTranslations] = result.value
        cache[wordName] = zhTranslations
        results.set(wordName, zhTranslations)
        return
      }

      console.warn(`Failed to fetch Chinese translation for ${wordName}: ${result.reason?.message || result.reason}`)
      cache[wordName] = []
      results.set(wordName, [])
    })
  }

  saveZhCache(cache)
  return results
}

function extractWordbookItems(xmlText, includeDeleted) {
  const annotations = extractAnnotations(xmlText)
  const studyListBlock = xmlText.match(/<StudyLists>([\s\S]*?)<\/StudyLists>/)

  if (!studyListBlock) {
    throw new Error('No <StudyLists> block found in EuDic backup')
  }

  const items = [...studyListBlock[1].matchAll(/<CustomizeListItem\s+([^>]+?)\s*\/>/g)].map((match) => parseAttributes(match[1]))
  const deduped = new Map()

  for (const item of items) {
    const word = (item.word || '').trim()
    if (!word) {
      continue
    }

    if (!includeDeleted && item.deleted === '1') {
      deduped.delete(word)
      continue
    }

    const prev = deduped.get(word)
    if (!prev) {
      deduped.set(word, item)
      continue
    }

    const prevTs = prev.serverTimestamp || prev.addTimeP || ''
    const currTs = item.serverTimestamp || item.addTimeP || ''
    if (currTs >= prevTs) {
      deduped.set(word, item)
    }
  }

  const words = [...deduped.values()]
    .sort((a, b) => {
      const left = a.addTimeP || ''
      const right = b.addTimeP || ''
      return right.localeCompare(left) || (a.word || '').localeCompare(b.word || '')
    })
    .map((item) => ({
      name: item.word.trim(),
      trans: [],
      annotation: annotations.get(item.word.trim()) || '',
      addedAt: formatDate(item.addTimeP || ''),
      rating: Number(item.rating || -1),
      searchCount: Number(item.searchCount || 0),
    }))

  return words
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const sourceFile = options.sourceFile || findLatestBackup(options.sourceDir)
  const xmlText = fs.readFileSync(sourceFile, 'utf8')
  const words = extractWordbookItems(xmlText, options.includeDeleted)
  const definitions = enrichDefinitions(words)
  const zhTranslations = await enrichChineseTranslations(words)

  const normalizedWords = words.map((word) => {
    const transEn = []
    const definition = definitions.get(word.name)
    if (definition) {
      transEn.push(definition)
    }
    if (word.annotation && word.annotation !== definition) {
      transEn.push(word.annotation)
    }

    const transZh = zhTranslations.get(word.name) ?? []
    const trans = transZh.length > 0 ? transZh : transEn

    return {
      name: word.name,
      trans,
      transZh,
      transEn,
      addedAt: word.addedAt,
      rating: word.rating,
      searchCount: word.searchCount,
    }
  })

  fs.mkdirSync(path.dirname(options.outputFile), { recursive: true })
  fs.writeFileSync(options.outputFile, `${JSON.stringify(normalizedWords, null, 2)}\n`)
  syncDictionaryLength(normalizedWords.length)

  const relativeOutput = path.relative(PROJECT_ROOT, options.outputFile)
  console.log(`Synced ${normalizedWords.length} words from ${sourceFile}`)
  console.log(`Wrote ${relativeOutput}`)
}

function syncDictionaryLength(length) {
  const source = fs.readFileSync(DICTIONARY_RESOURCE_FILE, 'utf8')
  const marker = "id: 'eudic-wordbook'"
  const markerIndex = source.indexOf(marker)

  if (markerIndex === -1) {
    return
  }

  const nextLengthIndex = source.indexOf('length:', markerIndex)
  if (nextLengthIndex === -1) {
    return
  }

  const next = `${source.slice(0, nextLengthIndex)}length: ${length}${source.slice(source.indexOf(',', nextLengthIndex))}`

  if (next !== source) {
    fs.writeFileSync(DICTIONARY_RESOURCE_FILE, next)
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
