export type Theme = 'dark' | 'medium' | 'light';
export type AccountRole = 'ADMIN' | 'GM' | 'PLAYER';
export type CampaignRole = 'GM' | 'PLAYER';
export type AbilityKey = 'STR' | 'DEX' | 'CON' | 'INT' | 'WIS' | 'CHA';

export interface User { id: string; username: string; displayName: string; role: AccountRole; theme: Theme; }
export interface AdminUserSummary { id: string; username: string; displayName: string; role: AccountRole; }
export interface RuleOption { id: string; name: string; sourcePage: number; summary?: string; common?: boolean; }
export interface ChoiceGroup { id: string; label: string; items: string[]; }
export interface LevelOneChoice { id: string; label: string; count?: number; options: RuleOption[]; }
export interface ClassOption extends RuleOption {
  hitDie: number; savingThrowProficiencies: string[]; skillChoice: { count: number; options: string[] };
  equipmentChoices: ChoiceGroup[]; armorProficiencies?: string[]; weaponProficiencies?: string[];
  toolProficiencies?: string[]; levelOneFeatures?: RuleOption[]; levelOneChoices?: LevelOneChoice[];
  armorClassRule?: { base: number; abilityKeys: AbilityKey[] };
}
export interface BackgroundOption extends RuleOption {
  abilityOptions: AbilityKey[]; skillProficiencies: string[]; toolProficiency?: string;
  originFeatId: string; equipmentChoices: ChoiceGroup[];
  languageChoice?: { count: number; options: string[] };
}
export interface SpeciesOption extends RuleOption { size: string; speed: number; languages: string[]; traits: RuleOption[]; }
export interface ArmorOption extends RuleOption { category: string; baseAC: number; dexCap?: number; shieldBonus?: number; }
export interface RulesOptions {
  rulesVersion: string; creationSteps: RuleOption[]; abilityScoreMethods: RuleOption[];
  classes: ClassOption[]; backgrounds: BackgroundOption[]; species: SpeciesOption[];
  languages: RuleOption[]; skills: Array<RuleOption & { ability: AbilityKey }>;
  originFeats: RuleOption[]; armors: ArmorOption[];
}
export interface CampaignSummary {
  id: string; name: string; description?: string; role: CampaignRole;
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
  abilityAssignments: Partial<Record<AbilityKey, number>>; abilityIncreases?: Partial<Record<AbilityKey, number>>;
  classId?: string; backgroundId?: string; speciesId?: string; alignment?: string; languageIds: string[]; skillIds: string[]; classSkillIds?: string[];
  equipmentChoices: Record<string, string | string[]>; classChoices: Record<string, string | string[]>;
  armorId?: string; shieldEquipped?: boolean; manualArmorClass?: number;
}
export interface AbilityRollGroup { dice: [number, number, number, number]; discarded: number; total: number; }
export interface AbilityRollSet { id: string; characterId: string; method: '4d6-drop-lowest'; rolledAt: string; groups: AbilityRollGroup[]; }
export interface StatEntry { id: string; name: string; modifier: number; proficient: boolean; expertise?: boolean; }
export interface EquipmentEntry { name: string; quantity: number; notes?: string; }
export interface ArmorClassBreakdown {
  mode: 'automatic' | 'manual' | string; armorName?: string; armorBase?: number; sourceLabel?: string;
  abilityKeys?: AbilityKey[]; abilityModifiers?: Partial<Record<AbilityKey, number>>;
  dexModifier: number; dexCap?: number; shieldBonus: number; manualValue?: number;
}
export interface CharacterSheet {
  abilityScores: Record<AbilityKey, number>; abilityModifiers: Record<AbilityKey, number>;
  savingThrows: StatEntry[]; skills: StatEntry[];
  hitPoints: { current: number; maximum: number; temporary: number };
  armorClass: number; armorClassBreakdown: ArmorClassBreakdown;
  initiative: number; speed: number; proficiencyBonus: number;
  equipment: EquipmentEntry[]; spellNotes: string;
}
export interface CharacterDetail {
  character: CharacterSummary; creationData: CreationData; sheet: CharacterSheet; abilityRollSet?: AbilityRollSet | null;
}
export interface CampaignMember { id: string; username: string; displayName: string; role: CampaignRole; }
export interface SessionEvent {
  id: string; sessionId: string; kind: 'note' | 'xp' | 'encounter'; text: string; amount?: number;
  createdBy: string | { id: string; displayName: string }; createdAt: string;
}
export interface SessionSummary {
  id: string; campaignId: string; startedAt: string; endedAt: string | null; status: string;
  createdBy: string | { id: string; displayName: string }; events: SessionEvent[];
}
export interface ShareSummary {
  id: string; campaignId: string; text: string; imageUrl?: string | null;
  createdBy: string | { id: string; displayName: string }; createdAt: string;
}
export interface CampaignDetail {
  campaign: CampaignSummary; members: CampaignMember[]; characters: CharacterSummary[];
  currentSession: SessionSummary | null; sessionHistory: SessionSummary[]; shares: ShareSummary[];
}
export interface SessionHistoryResponse { sessions: SessionSummary[]; }
export interface PrivateNote { text: string; }
export interface CreatedCharacter { id?: string; character?: CharacterSummary; }
