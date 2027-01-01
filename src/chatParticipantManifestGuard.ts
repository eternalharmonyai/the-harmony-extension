/**
 * Validates `package.json` chat participant contributions against VS Code's
 * `workbench.contrib.chatExtensionPointHandler` (`chatParticipants`) rules.
 *
 * WHY THIS GUARD EXISTS
 * ---------------------
 * In VS Code's workbench (`chatExtensionPointHandler`), third-party extensions
 * are NOT granted the internal `defaultChatParticipant` or `chatParticipantAdditions`
 * API proposals (allowlisted only for built-in `GitHub.copilot-chat`).
 *
 * If a third-party `package.json` declares `"modes"` or `"isDefault"` on a
 * `chatParticipants` entry, VS Code logs:
 *   `Extension '<id>' CANNOT use API proposal: defaultChatParticipant.`
 * and executes `continue;` — skipping `_chatAgentService.registerAgent(...)`
 * completely! Meanwhile, `vscode.chat.createChatParticipant(...)` in the
 * extension host fires `$registerAgent` over fire-and-forget RPC without
 * throwing, so `@harmony` silently stops turning blue in Native Chat.
 *
 * Conversely, when `"modes"` and `"isDefault"` are omitted, VS Code registers
 * non-default participants with `modes: ["agent", "ask", "edit"]` automatically.
 */

const ALLOWED_PARTICIPANT_KEYS = new Set([
    'id',
    'name',
    'fullName',
    'description',
    'isSticky',
    'sampleRequest',
    'when',
    'disambiguation',
    'commands',
]);

const ALLOWED_COMMAND_KEYS = new Set([
    'name',
    'description',
    'when',
    'sampleRequest',
    'isSticky',
    'disambiguation',
]);

const ALLOWED_DISAMBIGUATION_KEYS = new Set([
    'category',
    'description',
    'examples',
]);

// Extended invisible / formatting codepoints rejected by VS Code's containsInvisibleCharacter check.
const INVISIBLE_CHAR_RE = /[\u00AD\u034F\u061C\u180B-\u180E\u2000-\u200F\u202A-\u202F\u205F-\u206F\u2800\u3164\uFE00-\uFE0F\uFEFF\uFFA0]/;

export interface ChatParticipantManifestCheck {
    ok: boolean;
    issues: string[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function hasOwn(obj: Record<string, unknown>, key: string): boolean {
    return Object.prototype.hasOwnProperty.call(obj, key);
}

function validateDisambiguationArray(value: unknown, pathPrefix: string, issues: string[]): void {
    if (!Array.isArray(value)) {
        issues.push(`${pathPrefix} must be an array.`);
        return;
    }
    value.forEach((dEntry, dIdx) => {
        const itemPrefix = `${pathPrefix}[${dIdx}]`;
        if (!isPlainObject(dEntry)) {
            issues.push(`${itemPrefix} must be an object.`);
            return;
        }
        if (typeof dEntry.category !== 'string' || dEntry.category.trim().length === 0) {
            issues.push(`${itemPrefix} is missing required non-empty string "category".`);
        }
        if (typeof dEntry.description !== 'string' || dEntry.description.trim().length === 0) {
            issues.push(`${itemPrefix} is missing required non-empty string "description".`);
        }
        if (!Array.isArray(dEntry.examples)) {
            issues.push(`${itemPrefix} is missing required array "examples".`);
        }
        for (const k of Object.keys(dEntry)) {
            if (!ALLOWED_DISAMBIGUATION_KEYS.has(k)) {
                issues.push(`${itemPrefix} contains unsupported property "${k}" (VS Code sets additionalProperties: false on disambiguation).`);
            }
        }
    });
}

export function validateChatParticipantsManifest(packageJson: Record<string, unknown>): ChatParticipantManifestCheck {
    const issues: string[] = [];

    if (!isPlainObject(packageJson)) {
        return { ok: false, issues: ['package.json root is not an object.'] };
    }

    if (Array.isArray(packageJson.enabledApiProposals) && packageJson.enabledApiProposals.length > 0) {
        const names = packageJson.enabledApiProposals.map((item) => String(item)).join(', ');
        issues.push(
            `package.json declares "enabledApiProposals" ([${names}]), which blocks standard VSIX activation in stable VS Code.`
        );
    }

    const contributes = isPlainObject(packageJson.contributes) ? packageJson.contributes : undefined;
    const participants = contributes?.chatParticipants;
    if (!Array.isArray(participants) || participants.length === 0) {
        issues.push('contributes.chatParticipants is missing or empty — @harmony cannot register in VS Code Native Chat.');
        return { ok: false, issues };
    }

    const activationEvents = Array.isArray(packageJson.activationEvents)
        ? packageJson.activationEvents.filter((e): e is string => typeof e === 'string')
        : [];

    let foundHarmonyParticipant = false;

    participants.forEach((rawEntry, index) => {
        const prefix = `contributes.chatParticipants[${index}]`;
        if (!isPlainObject(rawEntry)) {
            issues.push(`${prefix} must be an object.`);
            return;
        }

        const id = typeof rawEntry.id === 'string' ? rawEntry.id : '';
        const name = typeof rawEntry.name === 'string' ? rawEntry.name : '';
        if (id === 'harmony.chat' && name === 'harmony') {
            foundHarmonyParticipant = true;
        }

        if (!id) {
            issues.push(`${prefix} is missing required string "id".`);
        } else if (!activationEvents.includes(`onChatParticipant:${id}`)) {
            issues.push(`activationEvents is missing "onChatParticipant:${id}".`);
        }

        if (!name) {
            issues.push(`${prefix} is missing required string "name".`);
        } else if (!/^[\w-]+$/.test(name)) {
            issues.push(`${prefix}.name "${name}" is invalid; VS Code requires /^[\\w-]+$/.`);
        }

        if (typeof rawEntry.fullName === 'string') {
            const strippedSpaces = rawEntry.fullName.replace(/ /g, '');
            if (INVISIBLE_CHAR_RE.test(strippedSpaces)) {
                issues.push(`${prefix}.fullName contains invisible characters, which VS Code's chatExtensionPointHandler rejects.`);
            }
            if (id === 'harmony.chat' && !/^[\x20-\x7E]+$/.test(rawEntry.fullName)) {
                issues.push(`${prefix}.fullName "${rawEntry.fullName}" contains non-ASCII characters that risk triggering VS Code's containsAmbiguousCharacter homoglyph check.`);
            }
        }

        if (hasOwn(rawEntry, 'modes') || hasOwn(rawEntry, 'isDefault')) {
            const badField = hasOwn(rawEntry, 'modes') ? 'modes' : 'isDefault';
            issues.push(
                `${prefix} declares "${badField}", which requires VS Code's private "defaultChatParticipant" API proposal and causes VS Code to skip registering @${name || 'harmony'} completely (omitting "modes" already registers non-default participants in ["agent", "ask", "edit"] automatically).`
            );
        }

        if (hasOwn(rawEntry, 'locations')) {
            issues.push(
                `${prefix} declares "locations", which requires VS Code's private "chatParticipantAdditions" API proposal and causes VS Code to skip registering @${name || 'harmony'}.`
            );
        }

        for (const key of Object.keys(rawEntry)) {
            if (!ALLOWED_PARTICIPANT_KEYS.has(key) && key !== 'modes' && key !== 'isDefault' && key !== 'locations') {
                issues.push(`${prefix} contains unsupported property "${key}" (VS Code sets additionalProperties: false on chatParticipants).`);
            }
        }

        if (hasOwn(rawEntry, 'disambiguation') && rawEntry.disambiguation !== undefined) {
            validateDisambiguationArray(rawEntry.disambiguation, `${prefix}.disambiguation`, issues);
        }

        if (hasOwn(rawEntry, 'commands') && rawEntry.commands !== undefined) {
            if (!Array.isArray(rawEntry.commands)) {
                issues.push(`${prefix}.commands must be an array.`);
            } else {
                const seenCommands = new Set<string>();
                rawEntry.commands.forEach((cmd, cIdx) => {
                    const cmdPrefix = `${prefix}.commands[${cIdx}]`;
                    if (!isPlainObject(cmd)) {
                        issues.push(`${cmdPrefix} must be an object.`);
                        return;
                    }
                    if (typeof cmd.name !== 'string' || cmd.name.trim().length === 0) {
                        issues.push(`${cmdPrefix} is missing required non-empty "name".`);
                    } else if (!/^[\w-]+$/.test(cmd.name)) {
                        issues.push(`${cmdPrefix}.name "${cmd.name}" must match /^[\\w-]+$/ (no leading slash or whitespace).`);
                    } else if (seenCommands.has(cmd.name)) {
                        issues.push(`${cmdPrefix}.name "${cmd.name}" is duplicated in ${prefix}.commands.`);
                    } else {
                        seenCommands.add(cmd.name);
                    }
                    for (const k of Object.keys(cmd)) {
                        if (!ALLOWED_COMMAND_KEYS.has(k)) {
                            issues.push(`${cmdPrefix} contains unsupported property "${k}" (VS Code sets additionalProperties: false on participant commands).`);
                        }
                    }
                    if (hasOwn(cmd, 'disambiguation') && cmd.disambiguation !== undefined) {
                        validateDisambiguationArray(cmd.disambiguation, `${cmdPrefix}.disambiguation`, issues);
                    }
                });
            }
        }
    });

    if (!foundHarmonyParticipant) {
        issues.push('contributes.chatParticipants must include { "id": "harmony.chat", "name": "harmony" }.');
    }

    return { ok: issues.length === 0, issues };
}

export interface SkillFrontmatterCheck {
    ok: boolean;
    name?: string;
    issues: string[];
}

/**
 * Validates a `SKILL.md` file's YAML frontmatter against VS Code's strict
 * YAML skill loader (`gopkg.in/yaml.v3`).
 *
 * Catches the two most common failure modes that trigger VS Code's
 * `"A customization failed to load ... failed to parse frontmatter"`:
 *  1. Missing opening `---` on line 1 while body contains `---` horizontal rules
 *     and markdown bold `**Use when**:` (parsed as a broken YAML `*` alias anchor).
 *  2. Unquoted YAML scalar values starting with reserved indicator characters
 *     (`*`, `&`, `@`, `` ` ``, `[`, `{`, `!`, `%`, `|>` without block newline).
 */
export function validateSkillFrontmatter(markdownText: string, label = 'SKILL.md'): SkillFrontmatterCheck {
    const issues: string[] = [];
    if (typeof markdownText !== 'string' || markdownText.trim().length === 0) {
        return { ok: false, issues: [`${label}: file is empty.`] };
    }

    const normalized = markdownText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
    const lines = normalized.split('\n');
    if (lines[0].trim() !== '---') {
        issues.push(
            `${label}: line 1 must be "---" to open YAML frontmatter (found "${lines[0].slice(0, 48)}"). Without an opening "---", markdown horizontal rules ("---") cause VS Code to parse markdown headings/bold text as invalid YAML.`
        );
        return { ok: false, issues };
    }

    let closingLineIdx = -1;
    for (let i = 1; i < lines.length; i++) {
        if (lines[i].trim() === '---') {
            closingLineIdx = i;
            break;
        }
    }
    if (closingLineIdx === -1) {
        issues.push(`${label}: missing closing "---" YAML frontmatter delimiter.`);
        return { ok: false, issues };
    }

    const fmLines = lines.slice(1, closingLineIdx);
    let foundName: string | undefined;
    let foundDescription = false;
    let inBlockScalar = false;
    let blockScalarBaseIndent = 0;

    for (let idx = 0; idx < fmLines.length; idx++) {
        const rawLine = fmLines[idx];
        const lineNo = idx + 2; // 1-indexed file line number
        const trimmed = rawLine.trim();
        if (!trimmed || trimmed.startsWith('#')) {
            continue;
        }

        const leadingSpaces = (rawLine.match(/^ */)?.[0] ?? '').length;
        if (rawLine.startsWith('\t')) {
            issues.push(`${label}: line ${lineNo} uses tab indentation, which YAML forbids.`);
            continue;
        }

        if (inBlockScalar) {
            if (leadingSpaces > blockScalarBaseIndent) {
                continue;
            }
            inBlockScalar = false;
        }

        const kvMatch = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(trimmed);
        if (!kvMatch) {
            if (leadingSpaces === 0) {
                issues.push(`${label}: line ${lineNo} is not a valid YAML "key: value" mapping entry ("${trimmed.slice(0, 48)}").`);
            }
            continue;
        }

        const key = kvMatch[1];
        const rawVal = kvMatch[2];

        if (/^[|>][+-]?\s*$/.test(rawVal)) {
            inBlockScalar = true;
            blockScalarBaseIndent = leadingSpaces;
            if (key === 'description') {
                foundDescription = true;
            }
            continue;
        }

        if (rawVal.length > 0 && /^[*&@`%!{}]/.test(rawVal)) {
            issues.push(
                `${label}: line ${lineNo} ("${key}") starts an unquoted YAML value with reserved indicator "${rawVal[0]}", which fails YAML frontmatter parsing. Quote the string or use "description: |".`
            );
        }

        const unquotedVal = rawVal.replace(/^(['"])(.*)\1$/, '$2').trim();
        if (key === 'name' && leadingSpaces === 0) {
            foundName = unquotedVal;
            if (!foundName) {
                issues.push(`${label}: line ${lineNo} "name" must not be empty.`);
            } else if (!/^[\w-]+$/.test(foundName)) {
                issues.push(`${label}: line ${lineNo} name "${foundName}" must match /^[\\w-]+$/.`);
            }
        } else if (key === 'description' && leadingSpaces === 0) {
            if (unquotedVal.length > 0) {
                foundDescription = true;
            }
        }
    }

    if (!foundName) {
        issues.push(`${label}: YAML frontmatter is missing required "name" field.`);
    }
    if (!foundDescription) {
        issues.push(`${label}: YAML frontmatter is missing required non-empty "description" field.`);
    }

    return { ok: issues.length === 0, name: foundName, issues };
}

