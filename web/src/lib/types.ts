export type Theme = 'dark' | 'medium' | 'light';
export type AccountRole = 'ADMIN' | 'GM' | 'PLAYER';
export type CampaignRole = 'GM' | 'PLAYER';
export type AbilityKey = 'STR' | 'DEX' | 'CON' | 'INT' | 'WIS' | 'CHA';

export interface User { id: string; username: string; displayName: string; role: AccountRole; theme: Theme; }
export interface AdminUserSummary { id: string; username: string; displayName: string; role: AccountRole; }
export interface RuleSpellChoice { id: string; kind: 'cantrip' | 'spell'; count: number; spellList: string; spellLevel: number; alwaysPrepared?: boolean; sourcePage?: number; freeCast?: { uses: number | 'proficiencyBonus'; recovery: 'longRest' }; canCastWithSlots?: boolean; }
export interface RuleSpellGrant { id: string; requiredLevel: number; spellId?: string; spellIds?: string[]; spellLevel?: number; alwaysPrepared: boolean; sourcePage?: number; ability?: AbilityKey; abilityChoiceId?: string; cantripReplacement?: 'longRest'; replaceSpellList?: string; choiceKey?: string; choiceValue?: string; freeCast?: { uses: number | 'proficiencyBonus'; recovery: 'longRest' }; }
export interface RuleResource { id: string; name?: string; max: { value?: number; formula?: string; min?: number }; maxByLevel?: number[]; recovery: { shortRest?: 'all' | { fromLevel?: number; amount?: number | 'all' }; longRest?: 'all' | { fromLevel?: number; amount?: number | 'all' } }; sourcePage?: number; spellId?: string; effect?: Record<string, unknown>; effects?: Record<string, unknown>; activation?: string; durationSeconds?: number; durationMinutes?: number; }
export interface SpellcastingProfile {
  ability: AbilityKey; cantrips: number; preparedSpells: number; spellList: string;
  slots: { system: 'standard' | 'pactMagic'; byLevel?: Record<string, number>; recovery: Array<'shortRest' | 'longRest'>; progression?: Array<{ classLevel: number; byLevel: Record<string, number>; pactSlotLevel?: number }> };
  preparation: { mode: 'prepared'; replaceOnClassLevelUp?: number; replaceOnLongRest?: number | 'any'; byLevel?: Array<{ classLevel: number; cantrips: number; preparedSpells: number }> };
  spellbook?: { startingEntries: number; addedPerClassLevel: number; preparedSpellsMustComeFromSpellbook?: boolean; sourcePage?: number };
  sourcePage?: number;
}
export interface SpellChoices {
  classCantrips?: string[]; classPreparedSpells?: string[]; wizardSpellbook?: string[];
  grants?: Record<string, string[]>; spellcastingAbilities?: Record<string, AbilityKey>;
}
export interface SpellComponents { verbal: boolean; somatic: boolean; material: boolean; materialDescription?: string | null; materialConsumed?: boolean; }
export interface SpellAreaGeometry {
  shape?: string; radiusMeters?: number; radiusFeet?: number; diameterMeters?: number;
  lengthMeters?: number; widthMeters?: number; heightMeters?: number; thicknessMeters?: number; sideMeters?: number;
  origin?: string; position?: string; pointMustBeVisible?: boolean;
}
export interface SpellArea extends SpellAreaGeometry { sourcePage?: number; options?: SpellAreaGeometry[]; }
export interface SpellOption {
  id: string; name: string; level: number; school: string; classes: string[]; sourcePage: number;
  castingTime?: string; range?: string; components?: SpellComponents; duration?: string; concentration?: boolean; ritual?: boolean;
  attackTypes?: string[]; savingThrows?: string[]; damageTypes?: string[]; damageDice?: string[]; healingDice?: string[];
  healing?: boolean; temporaryHitPoints?: boolean; conditionMentions?: string[]; tags?: string[]; combatSummary?: string;
  reviewNeeded?: string[]; area?: SpellArea;
}
export interface SpellCatalog { systemId?: string; providerKey: string; rulesVersion: string; dataAvailable: boolean; selectionStatus: 'approved' | 'draft'; detailsStatus: 'approved' | 'draft'; reviewNeededCount?: number; spells: SpellOption[]; }
export interface RuleOption {
  id: string; name: string; sourcePage: number; summary?: string; description?: string; common?: boolean;
  choiceKey?: string; choiceOptions?: Array<{ value: string; label?: string }>;
  repeatability?: { groupId: string; maxSelections: number; maxPerValue?: number; uniqueBy?: { choiceId: string; field: string; maxPerValue: number }; sourcePage?: number };
  proficiencyChoice?: { id: string; count: number; skillIds?: string[]; toolOptions?: Array<{ id: string; label: string }>; sourcePage?: number };
  spellChoices?: RuleSpellChoice[]; spellGrants?: RuleSpellGrant[]; spellcastingAbilityChoice?: { id: string; options: AbilityKey[]; sourcePage?: number };
  resources?: RuleResource[]; effects?: Record<string, unknown>; requiredLevel?: number;
}
export interface ChoiceGroup { id: string; label: string; items: string[]; itemLabels?: string[]; }
export type LevelOneChoiceOption = Omit<RuleOption, 'effects'> & { effects?: Array<Record<string, unknown>> };
export interface LevelOneChoice { id: string; label: string; count?: number; options: LevelOneChoiceOption[]; }
export interface ClassOption extends RuleOption {
  hitDie: number; savingThrowProficiencies: string[]; skillChoice: { count: number; options: string[] };
  equipmentChoices: ChoiceGroup[]; armorProficiencies?: string[]; weaponProficiencies?: string[];
  toolProficiencies?: string[]; levelOneFeatures?: RuleOption[]; levelOneChoices?: LevelOneChoice[];
  spellcasting?: SpellcastingProfile; armorClassRule?: { base: number; abilityKeys: AbilityKey[] };
}
export interface BackgroundOption extends RuleOption {
  abilityOptions: AbilityKey[]; skillProficiencies: string[]; toolProficiency?: string;
  originFeatId: string; equipmentChoices: ChoiceGroup[];
  languageChoice?: { count: number; options: string[] };
}
export interface SpeciesTrait extends RuleOption { choiceSummary?: string; }
export interface SpeciesOption extends RuleOption { size: string; speed: number; languages: string[]; traits: SpeciesTrait[]; }
export interface ArmorOption extends RuleOption { category: string; baseAC: number; dexCap?: number; shieldBonus?: number; }
export interface RulesOptions {
  rulesVersion: string; creationSteps: RuleOption[]; abilityScoreMethods: RuleOption[];
  classes: ClassOption[]; backgrounds: BackgroundOption[]; species: SpeciesOption[];
  languages: RuleOption[]; skills: Array<RuleOption & { ability: AbilityKey }>;
  originFeats: RuleOption[]; armors: ArmorOption[];
}
export interface SystemSummary { id: string; name: string; providerKey: string; enabled: boolean; }
export interface CampaignSummary {
  id: string; name: string; description?: string; systemId: string; systemName: string; minimumAbilityScore?: number | null; role: CampaignRole;
  master: { id: string; displayName: string }; memberCount: number; characterCount: number;
  activeSession: { id: string; startedAt: string } | null;
}
export interface CharacterSummary {
  id: string; campaignId: string; campaignName: string; name: string;
  owner: { id: string; displayName: string }; level: number;
  className: string | null; backgroundName: string | null; speciesName: string | null;
  completed: boolean; updatedAt: string;
}
export interface CreationData {
  rulesVersion: string; abilityMethod?: string; abilityRollSetId?: string;
  abilityAssignments: Partial<Record<AbilityKey, number | null>>; abilityIncreases?: Partial<Record<AbilityKey, number>>;
  classId?: string | null; backgroundId?: string | null; speciesId?: string | null; alignment?: string | null; languageIds: string[]; skillIds: string[]; classSkillIds?: string[];
  equipmentChoices: Record<string, string | string[]>; classChoices: Record<string, string | string[]>;
  armorId?: string; shieldEquipped?: boolean; manualArmorClass?: number | null;
  speciesChoices?: Record<string, string>; originFeatIds?: string[]; originFeatChoices?: Array<{ featId: string; proficiencyIds: string[] }>;
  classLevels?: Array<{ classId: string; level: number }>; spellChoices?: SpellChoices;
  hitPoints?: { current?: number | null; maximum?: number | null; temporary?: number | null }; equipment?: EquipmentEntry[];
}
export interface AbilityRollGroup { dice: [number, number, number, number]; discarded: number; total: number; rerolls?: number; }
export interface AbilityRollSet { id: string; characterId: string; method: '4d6-drop-lowest'; rolledAt: string; groups: AbilityRollGroup[]; }
export interface StatEntry { id: string; name: string; modifier: number | null; proficient: boolean; expertise?: boolean; }
export interface EquipmentEntry { name: string; quantity: number; notes?: string; }
export interface ArmorClassBreakdown {
  mode: 'automatic' | 'manual' | string; armorName?: string; armorBase?: number; sourceLabel?: string;
  abilityKeys?: AbilityKey[]; abilityModifiers?: Partial<Record<AbilityKey, number | null>>;
  dexModifier: number | null; dexCap?: number; shieldBonus: number; manualValue?: number;
}
export interface SheetFeature { id: string; name: string; summary: string; sourcePage?: number; category: string; choiceSummary?: string; }
export interface CharacterSheet {
  abilityScores: Record<AbilityKey, number | null>; abilityModifiers: Record<AbilityKey, number | null>;
  savingThrows: StatEntry[]; skills: StatEntry[];
  hitPoints: { current: number | null; maximum: number | null; temporary: number | null };
  armorClass: number | null; armorClassBreakdown: ArmorClassBreakdown;
  initiative: number | null; speed: number | null; proficiencyBonus: number;
  equipment: EquipmentEntry[]; spellNotes: string; features?: SheetFeature[];
}
export type ConditionId =
  | 'blinded' | 'charmed' | 'deafened' | 'frightened' | 'grappled' | 'incapacitated'
  | 'invisible' | 'paralyzed' | 'petrified' | 'poisoned' | 'prone' | 'restrained'
  | 'stunned' | 'unconscious';
export interface CharacterPlayState {
  hitPoints: { current: number; maximum: number; temporary: number };
  exhaustion: number;
  deathSaves: { successes: number; failures: number };
  deathSaveRollIds: string[];
  conditions: ConditionId[];
  hitDice: Record<string, { die: number; total: number; spent: number }>;
  slots: { normal: Record<string, { max: number; expended: number }>; pact: { level: number; max: number; expended: number } | null };
  uses: Record<string, { max: number; expended: number }>;
  spellCast?: Array<{ spellId: string; castingLevel: number; pool: string; mode: string; slotLevel: number; at: string }>;
  activeEffects?: Array<{ resourceId: string; startedAt: string; durationSeconds: number; effects: Record<string, unknown> }>;
  lastRestType?: 'short' | 'long' | null; spellPreparationChangesSinceLongRest?: number;
}
export interface CharacterDetail {
  character: CharacterSummary; creationData: CreationData; sheet: CharacterSheet; abilityRollSet?: AbilityRollSet | null;
  playState?: CharacterPlayState; spellChoices?: SpellChoices; isOwner?: boolean; systemId?: string;
}
export interface CampaignMember { id: string; username: string; displayName: string; role: CampaignRole; }
export interface CreatorSummary { id: string; displayName: string; }
export interface SessionEvent {
  id: string; sessionId: string; kind: 'note' | 'xp' | 'encounter'; text: string; amount?: number;
  createdBy: CreatorSummary; createdAt: string;
}
export interface SessionClock { startedAt: string; endedAt: string | null; pausedAt: string | null; pausedSeconds: number; }
export interface SessionSummary extends SessionClock {
  id: string; campaignId: string; status: string;
  createdBy: CreatorSummary; events: SessionEvent[];
}
export interface ShareSummary {
  id: string; campaignId: string; text: string; imageUrl?: string | null;
  createdBy: CreatorSummary; createdAt: string;
}
export interface CampaignDetail {
  campaign: CampaignSummary; members: CampaignMember[]; characters: CharacterSummary[];
  currentSession: SessionSummary | null; sessionHistory: SessionSummary[]; shares: ShareSummary[];
}
export interface SessionHistoryResponse { sessions: SessionSummary[]; }
export interface NotebookItem {
  id: string; kind: 'page' | 'card' | string; title: string; content: string;
  sortOrder: number; x: number | null; y: number | null; createdAt?: string; updatedAt?: string;
}
export interface NotebookMember { id: string; username: string; displayName: string; role: CampaignRole; }
export interface NotebookGrant { id: string; userId: string; username: string; displayName: string; noteId?: string | null; noteTitle?: string | null; scope: 'notebook' | 'page'; createdAt?: string; }
export interface NotebookResponse {
  character: { id: string; name: string; campaignId: string; campaignName: string }; access: 'owner' | 'shared'; items: NotebookItem[];
  notebookShares?: NotebookGrant[]; pageShares?: NotebookGrant[];
}
export interface SharedNotebookSummary {
  characterId: string; characterName: string; campaignId: string; campaignName: string;
  ownerId: string; ownerDisplayName: string; noteId: string | null; title: string;
  scope: 'notebook' | 'page'; sharedAt: string;
}
export interface RollDie { sides: number; results: number[]; }
export interface CampaignRoll {
  id: string; requestId?: string | null; eventSequence: string; campaignId: string; sessionId?: string | null; expression: string; reason: string;
  mode: 'normal' | 'advantage' | 'disadvantage'; visibility: 'public' | 'gm';
  dice: { count: number; sides: number; results: number[]; kept: number[]; mode: 'normal' | 'advantage' | 'disadvantage' };
  modifier: number; total: number; actor: { id: string; displayName: string };
  character: { id: string; name: string } | null; createdAt: string;
}
export interface CreatedCharacter { id?: string; character?: CharacterSummary; }
