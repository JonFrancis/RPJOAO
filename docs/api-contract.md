# API contract — MVP RPJOAO

This contract is for the first server-backed version. Use same-origin JSON APIs under /api. Auth uses an HTTP-only session cookie. The server owns authorization, all character calculations, campaign membership checks and roll results.

## Common behavior

- JSON errors: { "error": { "code": "forbidden", "message": "Ação não permitida." } }
- Global roles: ADMIN, GM, PLAYER. Registration always creates PLAYER. Campaign membership has a separate GM/PLAYER role.
- Unknown IDs and unauthorized records return the same not-found response where possible.
- Dates are ISO 8601 UTC.
- Web client never stores passwords or session identifiers in localStorage.

## Authentication and profile

- GET /api/auth/bootstrap-status -> { available: boolean }
- POST /api/auth/bootstrap -> { password: string } creates the pre-seeded admin credential once. Available only while the admin has no password. Bootstrap aceita senha/PIN de 4–256 caracteres, sem regra de complexidade.
- POST /api/auth/register -> { username, displayName, password }; password aceita 4–256 caracteres, incluindo PIN numérico, sem regra de complexidade.
- POST /api/auth/login -> { username, password }; aceita senhas de 1–256 caracteres para manter compatibilidade com contas existentes.
- POST /api/auth/logout
- GET /api/auth/me -> { id, username, displayName, role, theme }
- PATCH /api/profile -> { displayName?, theme? }; theme is dark | medium | light.

## Admin

- GET /api/admin/users -> user summaries
- PATCH /api/admin/users/:userId/role -> { role: "ADMIN" | "GM" | "PLAYER" }
- GET /api/admin/campaigns -> all campaign summaries

## Campaigns

- GET /api/campaigns -> campaigns the current user belongs to; Admin receives all.
- POST /api/campaigns -> { name, description?, systemId }; GM or Admin only. systemId must identify an enabled system with a loaded provider.
- GET /api/campaigns/:campaignId -> campaign, members, characters visible in that campaign, current session and latest shared posts.
- POST /api/campaigns/:campaignId/members -> { username }; GM/Admin only, existing user only.
- PATCH /api/campaigns/:campaignId/members/:userId/role -> { role: "GM" | "PLAYER" }; campaign GM/Admin only; owner remains GM.
- DELETE /api/campaigns/:campaignId/members/:userId -> GM/Admin only.

## Characters

- GET /api/characters -> characters owned by the current user across campaigns.
- POST /api/characters -> { campaignId, name, level?, completed?, creationData, playState? }; creates a draft by default. A supplied playState is accepted only for a manual import and is checked against class/level maxima.
- GET /api/characters/:characterId -> { character, systemId, creationData, spellChoices, playState, sheet, abilityRollSet }. spellChoices mirrors creationData.spellChoices.
- PATCH /api/characters/:characterId -> { name?, creationData?, completed?, level? }; owner or campaign GM/Admin. playState is changed through the rest/spell/resource endpoints.
- POST /api/characters/ability-rolls -> { characterId, method: "4d6-drop-lowest" }; server returns a saved roll set with six groups of four die values and six kept totals. The player later assigns totals to abilities. Only one set is generated for a given draft unless an Admin explicitly resets it.
- Roll method choices in the wizard: 4d6 drop lowest, standard array, point buy. The server validates assignments and point-buy budget using versioned rule data.

## Sessions and shared content

- GET /api/campaigns/:campaignId/sessions
- POST /api/campaigns/:campaignId/rolls -> { expression, reason, visibility?, characterId?, mode? }; the server generates and persists each roll. GET /api/campaigns/:campaignId/rolls returns the feed. GET /api/campaigns/:campaignId/rolls/stream emits event: roll, listens before replaying recent rows or rows after Last-Event-ID, deduplicates roll IDs per stream, and checks current membership/GM role before each event. Players receive public rolls only.
- POST /api/campaigns/:campaignId/sessions/start -> starts the campaign session if none is active.
- POST /api/campaigns/:campaignId/sessions/:sessionId/end -> ends the active session.
- POST /api/campaigns/:campaignId/sessions/:sessionId/events -> { kind: "note" | "xp" | "encounter", text, amount? }; GM/Admin only.
- POST /api/campaigns/:campaignId/shares -> multipart form: text and optional image (PNG, JPEG, WebP; limit 15 MB); GM/Admin only.
- GET /api/campaigns/:campaignId/shares -> posts visible to campaign members.
- GET /api/shares/:shareId/image -> authorized campaign members only.
- GET /api/characters/:characterId/private-note
- PUT /api/characters/:characterId/private-note -> { text }; only the owner can read or write it.

## State and permission rules

- Players see only their campaigns, their own characters, shared campaign posts and session history.
- Campaign GMs can manage their campaign roster and characters.
- A global GM or Admin may create campaigns; campaign membership determines abilities inside each campaign.
- Admin can assign global ADMIN, GM or PLAYER roles. Global changes do not rewrite campaign membership roles; campaign owner cannot be demoted from GM.
- Non-dice MVP updates can use normal HTTP refresh/polling. Shared dice use authenticated Server-Sent Events; no WebSocket dependency is required.

## Rules options endpoint

- GET /api/rules/2024/character-options -> { rulesVersion, creationSteps, abilityScoreMethods, classes, backgrounds, species, languages, skills, originFeats, armors }.
- Option entries always have id, name and sourcePage. Short summaries are original wording and kept brief.
- Class entry: id, name, hitDie, savingThrowProficiencies, skillChoice { count, options }, equipmentChoices [{ id, label, items }], optional armorProficiencies: string[], weaponProficiencies: string[], toolProficiencies: string[], levelOneFeatures: RuleOption[], levelOneChoices: [{ id, label, count?, options: RuleOption[] }], armorClassRule { base, abilityKeys }.
- Background entry: id, name, abilityOptions, skillProficiencies, toolProficiency?, originFeatId, equipmentChoices [{ id, label, items }].
- Species entry: id, name, size, speed, languages, traits [{ id, name, summary }].
- Skill entry: id, name, ability. Language entry: id, name. Origin feat entry: id, name, sourcePage. Armor entry: id, name, category, baseAC, dexCap?, shieldBonus?, sourcePage.
- The endpoint contains only structured choices needed for the level-1 wizard. It does not include full spell/monster catalogs or copied book descriptions.

## Response shapes

Use these field names in the web client and backend. Optional fields may be omitted when a draft is incomplete.

- User: id, username, displayName, role, theme.
- Campaign summary: id, name, description, role (GM or PLAYER), master { id, displayName }, memberCount, characterCount, activeSession { id, startedAt } or null.
- Campaign detail: campaign (summary), members [{ id, username, displayName, role }], characters [character summary], currentSession or null, sessionHistory [session summary], shares [share summary].
- Character summary: id, campaignId, campaignName, name, owner { id, displayName }, level, className (string or null), backgroundName (string or null), speciesName (string or null), completed, updatedAt.
- Character detail: { character, creationData, abilityRollSet?, sheet }. creationData contains rulesVersion, abilityMethod, abilityRollSetId, abilityAssignments, abilityIncreases, classId, backgroundId, speciesId, languageIds, skillIds, equipmentChoices, classChoices, armorId?, shieldEquipped? and manualArmorClass?. sheet contains abilityScores (STR, DEX, CON, INT, WIS, CHA), abilityModifiers, savingThrows, skills, hitPoints { current, maximum, temporary }, armorClass, armorClassBreakdown { mode, armorName?, armorBase?, dexModifier, dexCap?, shieldBonus, manualValue? }, initiative, speed, proficiencyBonus, equipment and spellNotes.
- Ability-roll set: { id, characterId, method, rolledAt, groups: [{ dice: [number, number, number, number], discarded, total }] }; groups always has six elements. Totals are assigned by the player after generation.
- GET /api/campaigns/:campaignId/sessions -> { sessions: [session summary with events] }. Session summary: { id, campaignId, startedAt, endedAt, status, createdBy, events: [session event] }. Session event: { id, sessionId, kind, text, amount?, createdBy, createdAt }.
- Share summary: { id, campaignId, text, imageUrl: string or null, createdBy, createdAt }.

The API returns only the fields allowed for the caller. A player receives only their own character summaries; a campaign GM/Admin receives all character summaries in that campaign. Private notes remain on the dedicated owner-only endpoint.

## Detail fields used by the client

- Character creation maps: abilityAssignments is keyed by STR/DEX/CON/INT/WIS/CHA; equipmentChoices and classChoices are string or string-array values keyed by choice ID.
- Sheet savingThrows and skills are arrays of { id, name, modifier, proficient, expertise? }. Equipment is [{ name, quantity, notes? }]. Spell tracking is a string field spellNotes for the first version.
- GET /api/campaigns/:campaignId/sessions returns { sessions: SessionSummary[] }; each session includes events: SessionEvent[].


## System-aware spell selection and play state

- GET /api/systems -> enabled systems whose provider data is loaded.
- GET /api/rules/systems/:systemId/character-options -> options from the system provider. /api/rules/2024/character-options remains a compatibility alias.
- GET /api/rules/systems/:systemId/spells -> { systemId, providerKey, rulesVersion, dataAvailable, selectionStatus, detailsStatus, spells }. Only the separately reviewed selection projection is served: each spell has { id, name, level, school, classes, sourcePage }. selectionStatus is approved; detailsStatus stays draft. The route does not return draft summaries, damage or saving-throw details.
- creationData.originFeatIds is the authoritative selected feat array. The background feat is first; Human includes the additional feat granted by Versatile as a second item. originFeatId remains the first-item compatibility alias.
- creationData.spellChoices has { classCantrips?: string[], classPreparedSpells?: string[], wizardSpellbook?: string[], grants?: Record<string,string[]>, spellcastingAbilities?: Record<string,'INT'|'WIS'|'CHA'> }. Each grant block for an origin feat uses a stable key such as magic-initiate-cleric:magic-initiate-cantrips; its ability choice uses magic-initiate-cleric:magic-initiate-ability. Class-level counts, allowed lists, slot circles and grant choices come from provider metadata. Completed guided sheets require all applicable choices. Manual imports may omit them; any submitted choices are still validated.
- PlayState v1 is server-owned: { version, hitPoints:{current,maximum,temporary}, exhaustion, abilityScoreReductions, hitDice:{[classId]:{die,total,spent}}, slots:{normal:{[level]:{max,expended}},pact:{level,max,expended}|null}, uses:{[resourceId]:{max,expended}}, spellCast:[...], activeEffects:[...], lastRestType }. New character imports may provide validated current values; clients cannot patch slot/resource counters directly.
- POST /api/characters/:characterId/spells/use -> { spellId, castingLevel, pool:'normal'|'pact'|'free'|'cantrip', grantId? }; server verifies that the spell is selected/prepared or granted, consumes the specified authoritative pool and returns { playState, cast }. Warlock pact slots are distinct from normal slots.
- POST /api/characters/:characterId/rest -> { type:'short'|'long', hitDiceSpent:number[] }; each hit die is its size (duplicates represent multiple dice). Short Rest requires at least 1 current HP. Long Rest requires an empty hitDiceSpent array and a fresh campaign GM/Admin authorization; the GM-triggered response includes rest.rulesReminder with the 16 in-game-hour minimum since the previous Long Rest. The server does not infer this interval from wall-clock time. It rolls short-rest healing, applies provider-defined recovery, and returns { playState, rest:{ type, hitDiceRolls, hitPointsRecovered, slotsRecovered, resourcesRecovered, completedAt, rulesReminder? } }. Long Rest starts at 1+ HP, restores HP and spent dice, reduces Exhaustion by one, clears tracked ability-score reductions and temporary HP, and resets only provider-defined resources. Short Rest restores Pact Magic slots and resources marked for Short Rest.
- POST /api/characters/:characterId/resources/use -> { resourceId, ...effect-specific fields }; currently supports Wizard Arcane Recovery, server-rolled Aasimar Healing Hands, Orc Adrenaline Rush and Relentless Endurance, plus provider effects stored as active effects when a duration is defined.
