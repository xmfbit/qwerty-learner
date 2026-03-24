import type { Dictionary, Word } from '@/typings'
import { getDictionaryChapters, isWeeklyChapterDictionary } from '@/utils/dictionaryChapters'
import { wordListFetcher } from '@/utils/wordListFetcher'
import { useMemo } from 'react'
import useSWR from 'swr'

export function useDictionaryChapters(dictionary: Pick<Dictionary, 'id' | 'url' | 'length'>) {
  const shouldLoadWordList = isWeeklyChapterDictionary(dictionary.id)
  const { data: words, error, isLoading } = useSWR<Word[]>(shouldLoadWordList ? dictionary.url : null, wordListFetcher)

  const chapters = useMemo(
    () => getDictionaryChapters(dictionary.id, dictionary.length, words),
    [dictionary.id, dictionary.length, words],
  )

  return {
    chapters,
    chapterCount: chapters.length,
    isLoading: shouldLoadWordList ? isLoading : false,
    error,
  }
}
