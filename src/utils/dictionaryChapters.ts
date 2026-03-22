import { CHAPTER_LENGTH } from '@/constants'
import type { Word } from '@/typings'
import { calcChapterCount } from '@/utils'

export const EUDIC_WORDBOOK_ID = 'eudic-wordbook'

const DAY_IN_MS = 24 * 60 * 60 * 1000

export type DictionaryChapter = {
  index: number
  label: string
  shortLabel: string
  wordCount: number
  dateRange?: string
}

type WeeklyChapterGroup = {
  chapterOffset: number
  words: Word[]
}

function formatMonthDay(date: Date) {
  return `${date.getMonth() + 1}/${date.getDate()}`
}

function parseAddedAt(value?: string) {
  if (!value) {
    return null
  }

  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{2}):(\d{2}))?$/)
  if (!match) {
    return null
  }

  const [, year, month, day, hour = '00', minute = '00'] = match
  const date = new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute))

  if (Number.isNaN(date.getTime())) {
    return null
  }

  return date
}

function getStartOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

function getWeeklyWindowRange(baseDate: Date, index: number) {
  const end = new Date(baseDate)
  end.setDate(baseDate.getDate() - index * 7)

  const start = new Date(end)
  start.setDate(end.getDate() - 6)

  return { start, end }
}

function getWeeklyChapterIndex(baseDate: Date, wordDate: Date) {
  const diffDays = Math.max(0, Math.floor((baseDate.getTime() - wordDate.getTime()) / DAY_IN_MS))
  return Math.floor(diffDays / 7)
}

function getWeeklyChapterGroups(words: Word[]): WeeklyChapterGroup[] {
  const datedWords = words
    .map((word) => ({ word, date: parseAddedAt(word.addedAt) }))
    .filter((item): item is { word: Word; date: Date } => item.date !== null)
    .sort((left, right) => right.date.getTime() - left.date.getTime())

  if (datedWords.length === 0) {
    return words.length > 0 ? [{ chapterOffset: 0, words }] : []
  }

  const today = getStartOfDay(new Date())
  const latestDate = getStartOfDay(datedWords[0].date)
  const hasWordsInRecentWeek = datedWords.some(({ date }) => today.getTime() - getStartOfDay(date).getTime() < DAY_IN_MS * 7)
  const baseDate = hasWordsInRecentWeek ? today : latestDate

  const groupedWords = new Map<number, Word[]>()

  for (const { word, date } of datedWords) {
    const chapterOffset = getWeeklyChapterIndex(baseDate, getStartOfDay(date))
    const group = groupedWords.get(chapterOffset)
    if (group) {
      group.push(word)
    } else {
      groupedWords.set(chapterOffset, [word])
    }
  }

  return [...groupedWords.entries()]
    .sort((left, right) => left[0] - right[0])
    .map(([chapterOffset, chapterWords]) => ({
      chapterOffset,
      words: chapterWords,
    }))
}

export function isWeeklyChapterDictionary(dictId: string) {
  return dictId === EUDIC_WORDBOOK_ID
}

export function getDictionaryChapters(dictId: string, totalWords: number, words?: Word[]): DictionaryChapter[] {
  if (!isWeeklyChapterDictionary(dictId) || !words || words.length === 0) {
    const chapterCount = calcChapterCount(totalWords)
    return Array.from({ length: chapterCount }, (_, index) => ({
      index,
      label: `第 ${index + 1} 章`,
      shortLabel: `第 ${index + 1} 章`,
      wordCount: index + 1 === chapterCount ? totalWords % CHAPTER_LENGTH || CHAPTER_LENGTH : CHAPTER_LENGTH,
    }))
  }

  const weeklyGroups = getWeeklyChapterGroups(words)

  if (weeklyGroups.length === 0) {
    return [
      {
        index: 0,
        label: '全部单词',
        shortLabel: '全部单词',
        wordCount: totalWords,
      },
    ]
  }

  const today = getStartOfDay(new Date())
  const latestWordDate = parseAddedAt(weeklyGroups[0].words[0]?.addedAt)
  const latestDate = getStartOfDay(latestWordDate || today)
  const hasWordsInRecentWeek = today.getTime() - latestDate.getTime() < DAY_IN_MS * 7
  const baseDate = hasWordsInRecentWeek ? today : latestDate

  return weeklyGroups.map(({ chapterOffset, words: chapterWords }, index) => {
      const { start, end } = getWeeklyWindowRange(baseDate, chapterOffset)
      const shortLabel = index === 0 ? '最近 7 天' : `第 ${index + 1} 周`
      return {
        index,
        shortLabel,
        label: `${shortLabel} (${formatMonthDay(start)}-${formatMonthDay(end)})`,
        wordCount: chapterWords.length,
        dateRange: `${formatMonthDay(start)}-${formatMonthDay(end)}`,
      }
    })
}

export function getWordsForChapter(dictId: string, words: Word[], chapterIndex: number) {
  if (!isWeeklyChapterDictionary(dictId)) {
    return words.slice(chapterIndex * CHAPTER_LENGTH, (chapterIndex + 1) * CHAPTER_LENGTH)
  }

  return getWeeklyChapterGroups(words)[chapterIndex]?.words ?? []
}
