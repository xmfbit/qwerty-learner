#!/usr/bin/env python3
import html
import json
import re
import sys
from pathlib import Path

from readmdict import MDX


DEFAULT_DICTS = [
    Path.home() / "Library" / "Eudb_en" / "OELDOnlineV1-51.mdx",
    Path.home() / "Library" / "Eudb_en" / "Vocabulary.com Dictionary.mdx",
]


def normalize_key(value: str) -> str:
    return value.strip().casefold()


def strip_html(raw: str) -> str:
    text = re.sub(r"<script[\s\S]*?</script>", " ", raw, flags=re.IGNORECASE)
    text = re.sub(r"<style[\s\S]*?</style>", " ", text, flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", " ", text)
    text = html.unescape(text)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def parse_oeld(entry_html: str) -> str:
    match = re.search(r'<span class="ind">([\s\S]*?)</span>', entry_html, flags=re.IGNORECASE)
    if not match:
        return ""
    return strip_html(match.group(1))


def parse_vocab(entry_html: str) -> str:
    match = re.search(r'<div class="i t s">([\s\S]*?)</div>', entry_html, flags=re.IGNORECASE)
    if not match:
        return ""
    return strip_html(match.group(1))


PARSERS = {
    "OELDOnlineV1-51.mdx": parse_oeld,
    "Vocabulary.com Dictionary.mdx": parse_vocab,
}


def extract_from_dict(dict_path: Path, pending_words: dict[str, str], results: dict[str, str]) -> None:
    if not dict_path.exists():
        return

    parser = PARSERS.get(dict_path.name)
    if not parser:
        return

    mdx = MDX(str(dict_path))
    for key, value in mdx.items():
        key_text = key.decode("utf-8", "ignore") if isinstance(key, bytes) else str(key)
        normalized = normalize_key(key_text)
        original_word = pending_words.get(normalized)
        if not original_word:
            continue

        entry_html = value.decode("utf-8", "ignore") if isinstance(value, bytes) else str(value)
        definition = parser(entry_html)
        if definition:
            results[original_word] = definition
            del pending_words[normalized]
            if not pending_words:
                return


def main() -> int:
    words = json.load(sys.stdin)
    pending_words = {normalize_key(word): word for word in words}
    results: dict[str, str] = {}

    for dict_path in DEFAULT_DICTS:
        if not pending_words:
            break
        extract_from_dict(dict_path, pending_words, results)

    json.dump(results, sys.stdout, ensure_ascii=False)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
