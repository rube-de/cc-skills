# Readable text of a review comment: bot markup removed, wording kept.
# Drops HTML comments, images, and collapsed "Prompt to fix / for AI agents" blocks
# (they repeat the comment for another agent), then layout tags, then blank runs.
# [\s\S] instead of "." so matches cross newlines without regex flags.
def clean_body:
  (. // "")
  | gsub("<!--[\\s\\S]*?-->"; "")
  | gsub("<details>(?:(?!</details>)[\\s\\S])*?Prompt (?:to fix|for AI agents)[\\s\\S]*?</details>"; "")
  | gsub("<picture>[\\s\\S]*?</picture>|<img\\b[^>]*>|<source\\b[^>]*>"; "")
  | gsub("</?(?:details|summary|dl|dd|dt|h[1-6]|br|p|div|sub|sup)\\b[^>]*>"; "")
  | gsub("\n[ \t]*(?:\n[ \t]*)+"; "\n\n")
  | gsub("^\\s+|\\s+$"; "");
