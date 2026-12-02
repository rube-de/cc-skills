# Readable text of a review comment: bot markup removed, wording kept.
# Drops HTML comments, images, and collapsed "Prompt to fix / for AI agents" blocks
# (they repeat the comment for another agent), then layout tags, then blank runs.
# [\s\S] instead of "." so matches cross newlines without regex flags.

# gsub that skips fenced, indented and inline code: they match first and are put back as they were.
# shortcut: 4-space list content after a blank line counts as indented code, so its markup stays. Parse Markdown if that gets noisy.
def gsub_outside_code($re; $to):
  gsub("(?<code>(?<![^\\n])[ \\t>]*(?<fence>`{3,}|~{3,})[^\\n]*\\n(?:[\\s\\S]*?\\n)??[ \\t>]*\\k<fence>[`~]*[ \\t]*(?![^\\n])"
    + "|(?:\\A|(?<=\\n\\n))(?: {4}| {0,3}\\t)[ \\t]*[^ \\t\\n][^\\n]*(?:\\n(?:[ \\t]*\\n)*(?: {4}| {0,3}\\t)[ \\t]*[^ \\t\\n][^\\n]*)*"
    + "|(?<!`)(?<tick>`+)(?!`)(?:(?!\\n[ \\t]*\\n)[\\s\\S])+?(?<!`)\\k<tick>(?!`))|" + $re;
    .code // $to);

def clean_body:
  (. // "")
  | gsub("\r\n"; "\n")
  # Blank lines first, so indented code always follows a bare "\n\n" or the start.
  | gsub("\\A(?:[ \\t]*\\n)+"; "")
  | gsub_outside_code("\\n(?:[ \\t]*\\n)+"; "\n\n")
  | gsub_outside_code("<!--[\\s\\S]*?-->"
      + "|<details>\\s*<summary>(?:<[^>]*>|[^\\w<`])*Prompt (?:to fix|for AI [Aa]gents)\\b(?:(?!</summary>)[\\s\\S])*</summary>[\\s\\S]*?</details>"
      + "|<picture>[\\s\\S]*?</picture>|<img\\b[^>]*>|<source\\b[^>]*>"; "")
  # A tag with a backtick on both sides is quoted code too, even when escaped backticks break the span.
  | "</?(?:details|summary|dl|dd|dt|h[1-6]|br|p|div|sub|sup)\\b[^>]*>" as $tag
  | gsub_outside_code("(?<!`)" + $tag + "|" + $tag + "(?!\\\\?`)"; "")
  | gsub_outside_code("\\n(?:[ \\t]*\\n)+"; "\n\n")
  | gsub("\\A(?:[ \\t]*\\n)+|\\s+\\z"; "");
