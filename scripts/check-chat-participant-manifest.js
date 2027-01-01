#!/usr/bin/env node
'use strict';
/**
 * Gate: VS Code `@harmony` (`chatParticipants`) Manifest & Registration Guard
 *
 * Prevents shipping any `package.json` property on `contributes.chatParticipants`
 * that causes VS Code's `workbench.contrib.chatExtensionPointHandler` to reject
 * `@harmony` at runtime (such as `"modes"`, `"isDefault"`, or `"locations"`,
 * which require internal proposed APIs granted only to `GitHub.copilot-chat`,
 * causing VS Code to log `CANNOT use API proposal` and `continue;` past
 * `_chatAgentService.registerAgent` so `@harmony` never turns blue).
 *
 * Usage:
 *   node scripts/check-chat-participant-manifest.js --self-test
 *   node scripts/check-chat-participant-manifest.js
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const compiledGuardPath = path.join(ROOT, 'out', 'chatParticipantManifestGuard.js');

if (!fs.existsSync(compiledGuardPath)) {
    console.error('[check:chat-participant-manifest] Missing out/chatParticipantManifestGuard.js — run "npm run compile" first.');
    process.exit(1);
}

const { validateChatParticipantsManifest, validateSkillFrontmatter } = require(compiledGuardPath);

let passed = 0;
let failed = 0;

function check(label, condition, detail) {
    if (condition) {
        passed += 1;
        console.log(`  PASS  ${label}`);
    } else {
        failed += 1;
        console.error(`  FAIL  ${label}${detail ? ` — ${detail}` : ''}`);
    }
}

function makeCleanFixture() {
    return {
        name: 'harmony-extension',
        activationEvents: ['onChatParticipant:harmony.chat'],
        contributes: {
            chatParticipants: [
                {
                    id: 'harmony.chat',
                    fullName: 'Harmony',
                    name: 'harmony',
                    description: 'Standalone Harmony coding agent with workspace tools.',
                    isSticky: true,
                    commands: [
                        { name: 'reset', description: 'Reset the conversation thread.' },
                        { name: 'status', description: 'Show status.' },
                    ],
                },
            ],
        },
    };
}

function runSelfTests() {
    console.log('\n[check:chat-participant-manifest] self-test (behavioral negative controls)');

    const clean = validateChatParticipantsManifest(makeCleanFixture());
    check('clean manifest passes (auto-gets agent, ask, edit modes in VS Code)', clean.ok === true, JSON.stringify(clean.issues));

    // Regression check: declaring "modes" triggers VS Code's defaultChatParticipant rejection for non-built-in extensions
    const withModes = makeCleanFixture();
    withModes.contributes.chatParticipants[0].modes = ['ask', 'agent', 'edit'];
    const rModes = validateChatParticipantsManifest(withModes);
    check(
        'planted "modes": ["ask","agent","edit"] fails loudly naming defaultChatParticipant',
        rModes.ok === false && rModes.issues.some((i) => i.includes('defaultChatParticipant')),
        JSON.stringify(rModes)
    );

    const withDefault = makeCleanFixture();
    withDefault.contributes.chatParticipants[0].isDefault = true;
    const rDefault = validateChatParticipantsManifest(withDefault);
    check(
        'planted "isDefault": true fails loudly naming defaultChatParticipant',
        rDefault.ok === false && rDefault.issues.some((i) => i.includes('defaultChatParticipant')),
        JSON.stringify(rDefault)
    );

    const withLocations = makeCleanFixture();
    withLocations.contributes.chatParticipants[0].locations = ['panel'];
    const rLocations = validateChatParticipantsManifest(withLocations);
    check(
        'planted "locations": ["panel"] fails loudly naming chatParticipantAdditions',
        rLocations.ok === false && rLocations.issues.some((i) => i.includes('chatParticipantAdditions')),
        JSON.stringify(rLocations)
    );

    const withUnknownKey = makeCleanFixture();
    withUnknownKey.contributes.chatParticipants[0].unexpectedKey = true;
    const rUnknown = validateChatParticipantsManifest(withUnknownKey);
    check(
        'planted unknown participant property fails additionalProperties:false check',
        rUnknown.ok === false && rUnknown.issues.some((i) => i.includes('unexpectedKey')),
        JSON.stringify(rUnknown)
    );

    const withInvalidName = makeCleanFixture();
    withInvalidName.contributes.chatParticipants[0].name = 'harmony chat!';
    const rInvalidName = validateChatParticipantsManifest(withInvalidName);
    check(
        'planted invalid participant name fails /^[\\w-]+$/ check',
        rInvalidName.ok === false && rInvalidName.issues.some((i) => i.includes('harmony chat!')),
        JSON.stringify(rInvalidName)
    );

    const withInvisibleChar = makeCleanFixture();
    withInvisibleChar.contributes.chatParticipants[0].fullName = 'Har\u200Bmony';
    const rInvisible = validateChatParticipantsManifest(withInvisibleChar);
    check(
        'planted zero-width character in fullName fails check',
        rInvisible.ok === false && rInvisible.issues.some((i) => i.includes('invisible')),
        JSON.stringify(rInvisible)
    );

    const withMissingActivation = makeCleanFixture();
    withMissingActivation.activationEvents = [];
    const rMissingAct = validateChatParticipantsManifest(withMissingActivation);
    check(
        'planted missing onChatParticipant:harmony.chat activationEvent fails check',
        rMissingAct.ok === false && rMissingAct.issues.some((i) => i.includes('onChatParticipant:harmony.chat')),
        JSON.stringify(rMissingAct)
    );

    const withEnabledProposals = makeCleanFixture();
    withEnabledProposals.enabledApiProposals = ['defaultChatParticipant'];
    const rProposals = validateChatParticipantsManifest(withEnabledProposals);
    check(
        'planted enabledApiProposals in shipped package.json fails check',
        rProposals.ok === false && rProposals.issues.some((i) => i.includes('enabledApiProposals')),
        JSON.stringify(rProposals)
    );

    const withBadCmdProp = makeCleanFixture();
    withBadCmdProp.contributes.chatParticipants[0].commands[0].modes = ['ask'];
    const rBadCmd = validateChatParticipantsManifest(withBadCmdProp);
    check(
        'planted unsupported property inside commands[] fails check',
        rBadCmd.ok === false && rBadCmd.issues.some((i) => i.includes('commands[0]')),
        JSON.stringify(rBadCmd)
    );

    const withHomoglyph = makeCleanFixture();
    withHomoglyph.contributes.chatParticipants[0].fullName = '\u041Darmony'; // Cyrillic Н
    const rHomoglyph = validateChatParticipantsManifest(withHomoglyph);
    check(
        'planted Cyrillic homoglyph in fullName fails containsAmbiguousCharacter guard',
        rHomoglyph.ok === false && rHomoglyph.issues.some((i) => i.includes('containsAmbiguousCharacter')),
        JSON.stringify(rHomoglyph)
    );

    const withDupCmd = makeCleanFixture();
    withDupCmd.contributes.chatParticipants[0].commands.push({ name: 'reset', description: 'dup' });
    const rDupCmd = validateChatParticipantsManifest(withDupCmd);
    check(
        'planted duplicate slash command name fails check',
        rDupCmd.ok === false && rDupCmd.issues.some((i) => i.includes('duplicated')),
        JSON.stringify(rDupCmd)
    );

    const withBadNestedDisambig = makeCleanFixture();
    withBadNestedDisambig.contributes.chatParticipants[0].commands[0].disambiguation = [{}];
    const rBadDisambig = validateChatParticipantsManifest(withBadNestedDisambig);
    check(
        'planted incomplete nested commands[].disambiguation[] fails required-fields check',
        rBadDisambig.ok === false &&
            rBadDisambig.issues.some((i) => i.includes('category')) &&
            rBadDisambig.issues.some((i) => i.includes('examples')),
        JSON.stringify(rBadDisambig)
    );

    const validSkill = validateSkillFrontmatter(
        '---\nname: harmony-orchestrate\ndescription: |\n  Cross-project multi-model consensus skill.\n---\n\n# Harmony Orchestrate\n',
        'harmony-orchestrate/SKILL.md'
    );
    check(
        'valid SKILL.md YAML frontmatter passes validateSkillFrontmatter',
        validSkill.ok === true && validSkill.name === 'harmony-orchestrate',
        JSON.stringify(validSkill)
    );

    const missingFrontmatter = validateSkillFrontmatter(
        '# Harmony Orchestrate — Cross-Project Skill\n\n**Use when**: The user asks to orchestrate.\n\n---\n\n## Body\n',
        'harmony-orchestrate/SKILL.md'
    );
    check(
        'SKILL.md missing opening "---" (exact line-3 "**Use when**" YAML anchor crash) fails loudly',
        missingFrontmatter.ok === false && missingFrontmatter.issues.some((i) => i.includes('line 1 must be "---"')),
        JSON.stringify(missingFrontmatter)
    );

    const unquotedStarDesc = validateSkillFrontmatter(
        '---\nname: harmony-orchestrate\ndescription: **Multi-model consensus** skill\n---\n\n# Body\n',
        'harmony-orchestrate/SKILL.md'
    );
    check(
        'SKILL.md with unquoted leading "*" YAML alias indicator on line 3 fails loudly',
        unquotedStarDesc.ok === false && unquotedStarDesc.issues.some((i) => i.includes('reserved indicator "*"')),
        JSON.stringify(unquotedStarDesc)
    );

    console.log(`\n[check:chat-participant-manifest] self-test: ${passed} passed, ${failed} failed.`);
    if (failed > 0) process.exit(1);
}

function runLiveCheck() {
    console.log('\n[check:chat-participant-manifest] Verifying shipped package.json & runtime registration guards...');

    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const res = validateChatParticipantsManifest(pkg);
    check(
        'shipped package.json chatParticipants passes all VS Code schema & non-proposed-API rules',
        res.ok === true,
        res.issues.join(' | ')
    );

    const harmonyEntry = (pkg?.contributes?.chatParticipants || []).find((p) => p && p.id === 'harmony.chat');
    check(
        'harmony.chat omits "modes", "isDefault", and "locations" (so VS Code registers @harmony in agent, ask & edit)',
        Boolean(harmonyEntry && !('modes' in harmonyEntry) && !('isDefault' in harmonyEntry) && !('locations' in harmonyEntry)),
        JSON.stringify(harmonyEntry)
    );

    const extSrc = fs.readFileSync(path.join(ROOT, 'src', 'extension.ts'), 'utf8');
    const selfToolsSrc = fs.readFileSync(path.join(ROOT, 'src', 'selfTools.ts'), 'utf8');
    const quickSetupSrc = fs.readFileSync(path.join(ROOT, 'src', 'freshMachineQuickSetup.ts'), 'utf8');
    check(
        'src/extension.ts wires validateChatParticipantsManifest + recordRouteGuardEvent + showErrorMessage (AGENTS.md §6)',
        extSrc.includes('validateChatParticipantsManifest(') &&
            extSrc.includes("recordRouteGuardEvent('vscode-lm', 'native', 'harmony.chat'") &&
            extSrc.includes('showErrorMessage(')
    );
    check(
        'src/selfTools.ts SelfDiagnoseTool validates both installed and source chatParticipants manifests',
        selfToolsSrc.includes('validateChatParticipantsManifest(') &&
            selfToolsSrc.includes('installedParticipantCheck') &&
            selfToolsSrc.includes('sourceParticipantCheck')
    );
    check(
        'src/freshMachineQuickSetup.ts stores Tencent via secretKeyFor("tencent") and preserves slots [1..3] on re-run',
        quickSetupSrc.includes("secretKeyFor('tencent')") &&
            quickSetupSrc.includes('existingSlots[1]') &&
            quickSetupSrc.includes('existingSlots[2]') &&
            quickSetupSrc.includes('existingSlots[3]')
    );

    console.log(`\n[check:chat-participant-manifest] ${passed} passed, ${failed} failed.`);
    if (failed > 0) process.exit(1);
}

if (process.argv.includes('--self-test')) {
    runSelfTests();
} else {
    runLiveCheck();
}
