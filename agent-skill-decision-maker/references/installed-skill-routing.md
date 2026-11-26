# Route tasks to an installed Skill

1. **Find a usable installation.** Keep the user's task and constraints for the handoff. Start with the requested tool or the current Agent when it is known. Use the local list to match the capability against each installation's description, including Skills with unexpected names. If a Skill is named explicitly, use `search --exact`. With no tool restriction, check all local installations when the initial tool has no match. Exclude this manager from the candidates.

   ```bash
   node "/absolute/skill/scripts/skillctl.mjs" list --tool codex
   node "/absolute/skill/scripts/skillctl.mjs" list
   ```

2. **Check and invoke the selected Skill.** Confirm the requested capability in the selected installation's `SKILL.md`. Use the Agent's Skill mechanism when it can select that copy. Otherwise, load `SKILL.md` from the verified installation path and follow its workflow, resolving references relative to its directory. Pass through the original task and constraints. Return the completed work and identify the Skill that was used. Ask the user to choose only if the task leaves a material ambiguity between usable candidates.
3. **Report an unavailable handoff.** If the scan finds no usable installed Skill, report the tools checked and any scan issues. If a match exists only in another tool and cannot be used here or falls outside the requested scope, report its actual installation tool and path. End the task route at the lookup result. Use the [online discovery workflow](online-discovery.md) when the user asks for online candidates.
