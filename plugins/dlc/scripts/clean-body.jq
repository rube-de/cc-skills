# Readable text of a review comment: bot markup removed, wording kept.
# Drops HTML comments, images, and collapsed "Prompt to fix / for AI agents" blocks
# (they repeat the comment for another agent), then layout tags, then blank runs.
# [\s\S] instead of "." so matches cross newlines without regex flags.

# gsub that skips fenced blocks and inline code: they match first and are put back as they were.
def gsub_outside_code($re; $to):
  gsub("(?<code>(?<![^\\n])[ \\t>]*(?<fence>`{3,}|~{3,})[^\\n]*\\n(?:[\\s\\S]*?\\n)??[ \\t>]*\\k<fence>[`~]*[ \\t]*(?![^\\n])"
    + "|(?<!`)(?<tick>`+)(?!`)(?:(?!\\n[ \\t]*\\n)[\\s\\S])+?(?<!`)\\k<tick>(?!`))|" + $re;
    .code // $to);

def clean_body:
  (. // "")
  | gsub("\r\n"; "\n")
  | gsub_outside_code("<!--[\\s\\S]*?-->"
      + "|<details>(?:(?!</?details>)[\\s\\S])*?Prompt (?:to fix|for AI agents)[\\s\\S]*?</details>"
      + "|<picture>[\\s\\S]*?</picture>|<img\\b[^>]*>|<source\\b[^>]*>"; "")
  # A tag with a backtick on both sides is quoted code too, even when escaped backticks break the span.
  | "</?(?:details|summary|dl|dd|dt|h[1-6]|br|p|div|sub|sup)\\b[^>]*>" as $tag
  | gsub_outside_code("(?<!`)" + $tag + "|" + $tag + "(?!\\\\?`)"; "")
  | gsub_outside_code("\\n(?:[ \\t]*\\n)+"; "\n\n")
  | gsub("\\A(?:[ \\t]*\\n)+|\\s+\\z"; "");
