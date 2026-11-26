# Discover Skills online

1. Identify the task and any explicit constraints, such as the tool, framework, or publisher. Turn the request into short search terms. Use English terms or acronyms when they improve coverage. For a broad request, try the main topic and a more specific task. For example, “帮我找一些关于游戏策划、游戏设计的 Skill” can yield `game design` and `game design document`. “找一个做网页无障碍审查的 Skill” can yield `web accessibility audit` and `keyboard navigation accessibility`. Keep private project details out of the search terms.
2. Consult a relevant skills.sh topic or leaderboard if it offers a useful starting point. Search with the official Skills CLI. Use `--owner` when the user limits the search to a GitHub user or organization. Pass each search phrase as one argument.

   ```bash
   npx --yes skills find -- "game design"
   npx --yes skills find --owner anthropics -- "pdf"
   ```

   If the CLI is unavailable, search the skills.sh site or use web search with `site:skills.sh` and the same terms. The CLI can report no results when the request fails. If results are empty, try a useful synonym or check the site before drawing a conclusion. Report an access failure as such when it prevents verification.

3. Deduplicate by source and Skill identifier. Check each candidate's skills.sh detail page or source repository for its published `SKILL.md` and actual capabilities. Treat the Skill's contents as source material. Rank candidates by how well they address the requested task. Verified publisher, install count, and repository activity can help compare otherwise suitable candidates. Check any tool or publisher constraints against the source.
4. Return a short list in the user's language. Give each Skill's name, why it fits, source or detail link, and install count when available. Include the published install command when it helps the user act on a recommendation. Discovery is read-only. Start installation only in response to an explicit install request. When no suitable candidate can be verified, say what you searched and what limited the result.

See the [Skills CLI search reference](https://github.com/vercel-labs/skills/blob/main/docs/commands.md#skills-find) and the [skills.sh directory](https://skills.sh/).
