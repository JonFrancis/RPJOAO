import assert from 'node:assert/strict';
import test from 'node:test';
import { abilityScoresBelowMinimum, deriveSheet } from '../src/character-service.js';
import { getRuleOptions } from '../src/rules.js';

test('campaign minimum identifies base scores below the configured threshold', () => {
  assert.deepEqual(
    abilityScoresBelowMinimum({ STR: 8, DEX: 10, CON: 14, INT: 7, WIS: 11, CHA: 10 }, 10),
    ['STR', 'INT']
  );
  assert.deepEqual(abilityScoresBelowMinimum({ STR: 15, DEX: 14 }, 10), []);
  assert.deepEqual(abilityScoresBelowMinimum({ STR: 8 }, null), []);
});

test('level-one hit points include Constitution and per-level species bonus', async () => {
  const fighter = await deriveSheet({
    providerKey: 'dnd-2024',
    level: 1,
    creationData: {
      classId: 'fighter',
      abilityMethod: 'standard-array',
      abilityAssignments: { STR: 15, DEX: 14, CON: 14, INT: 12, WIS: 10, CHA: 8 },
    },
    playState: {},
  });
  assert.equal(fighter.hitPoints.maximum, 12);
  assert.equal(fighter.hitPoints.current, 12);

  const options = await getRuleOptions('dnd-2024');
  const bonusSpecies = options.species.find((species) => species.hitPointBonusPerLevel === 1);
  assert.ok(bonusSpecies, 'D&D 2024 species data should include the +1 HP per level trait');
  const wizard = await deriveSheet({
    providerKey: 'dnd-2024',
    level: 1,
    creationData: {
      classId: 'wizard',
      speciesId: bonusSpecies.id,
      abilityMethod: 'standard-array',
      abilityAssignments: { STR: 8, DEX: 12, CON: 10, INT: 15, WIS: 14, CHA: 13 },
    },
    playState: {},
  });
  assert.equal(wizard.hitPoints.maximum, 7);
  assert.equal(wizard.hitPoints.current, 7);
});

test('level-up calculation uses the Constitution modifier for each additional level', async () => {
  const fighter = await deriveSheet({
    providerKey: 'dnd-2024',
    level: 2,
    creationData: {
      classId: 'fighter',
      abilityMethod: 'standard-array',
      abilityAssignments: { STR: 15, DEX: 14, CON: 14, INT: 12, WIS: 10, CHA: 8 },
    },
    playState: {},
  });
  assert.equal(fighter.hitPoints.maximum, 20);
});
