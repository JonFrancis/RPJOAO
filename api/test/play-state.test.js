import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { applyHealing, createPlayState, prepareCharacterPatchPlayState, recordDeathSaveRoll, updateCombatState, useResource } from '../src/play-state.js';
import { getRuleOptions } from '../src/rules.js';

const creationData = {
  classId: 'fighter',
  abilityMethod: 'standard-array',
  abilityAssignments: { STR: 15, DEX: 14, CON: 14, INT: 12, WIS: 10, CHA: 8 },
};

async function newState() {
  const options = await getRuleOptions('dnd-2024');
  return createPlayState({ creationData, level: 1, options });
}

test('combat updates persist hit points, temporary hit points, exhaustion, and conditions', async () => {
  const state = await newState();
  const updated = updateCombatState({
    state,
    input: { hitPoints: { current: 0, temporary: 4 }, exhaustion: 2, conditions: ['prone', 'poisoned'] },
  });

  assert.equal(updated.hitPoints.current, 0);
  assert.equal(updated.hitPoints.temporary, 4);
  assert.equal(updated.exhaustion, 2);
  assert.deepEqual(updated.conditions, ['prone', 'poisoned']);
  assert.deepEqual(updated.deathSaves, { successes: 0, failures: 0 });
});

test('death save marks can only be changed at zero HP and reset when HP changes', async () => {
  const state = await newState();
  assert.throws(() => updateCombatState({
    state,
    input: { deathSaves: { successes: 1, failures: 0 } },
  }), /só podem ser marcados com 0 pontos de vida/);

  const atZero = updateCombatState({ state, input: { hitPoints: { current: 0 } } });
  const marked = updateCombatState({
    state: atZero,
    input: { deathSaves: { successes: 2, failures: 1 } },
  });
  assert.deepEqual(marked.deathSaves, { successes: 2, failures: 1 });

  const healed = updateCombatState({ state: marked, input: { hitPoints: { current: 1 } } });
  assert.deepEqual(healed.deathSaves, { successes: 0, failures: 0 });
});

test('combat update rejects invalid HP, duplicate conditions, and counters above three', async () => {
  const state = await newState();
  assert.throws(() => updateCombatState({
    state,
    input: { hitPoints: { current: state.hitPoints.maximum + 1 } },
  }), /não podem exceder o máximo/);
  assert.throws(() => updateCombatState({
    state,
    input: { conditions: ['prone', 'prone'] },
  }), /Confira PV, testes contra a morte/);
  const atZero = updateCombatState({ state, input: { hitPoints: { current: 0 } } });
  assert.throws(() => updateCombatState({
    state: atZero,
    input: { deathSaves: { successes: 4, failures: 0 } },
  }), /Confira PV, testes contra a morte/);
});

test('death saves reject impossible terminal combinations and positive HP with marks', async () => {
  const state = await newState();
  const atZero = updateCombatState({ state, input: { hitPoints: { current: 0 } } });
  assert.throws(() => updateCombatState({
    state: atZero,
    input: { deathSaves: { successes: 3, failures: 3 } },
  }), /Confira PV, testes contra a morte/);

  const options = await getRuleOptions('dnd-2024');
  assert.throws(() => createPlayState({
    creationData,
    level: 1,
    options,
    initialState: {
      version: 1,
      hitPoints: { ...state.hitPoints, current: 1 },
      deathSaves: { successes: 1, failures: 0 },
    },
  }), /Confira valores e limites do estado de jogo/);
});

test('death save rolls apply atomically, are idempotent, and clear unconscious on a natural 20', async () => {
  const state = await newState();
  const atZero = updateCombatState({
    state,
    input: { hitPoints: { current: 0 }, conditions: ['unconscious'] },
  });
  const firstRollId = randomUUID();
  const failed = recordDeathSaveRoll({ state: atZero, rollId: firstRollId, natural: 1 });
  assert.deepEqual(failed.state.deathSaves, { successes: 0, failures: 2 });
  const success = recordDeathSaveRoll({ state: failed.state, rollId: randomUUID(), natural: 12 });
  assert.deepEqual(success.state.deathSaves, { successes: 1, failures: 2 });

  const critical = recordDeathSaveRoll({ state: atZero, rollId: randomUUID(), natural: 20 });
  assert.equal(critical.state.hitPoints.current, 1);
  assert.deepEqual(critical.state.deathSaves, { successes: 0, failures: 0 });
  assert.deepEqual(critical.state.conditions, []);
  assert.equal(critical.clearedUnconscious, true);
  const duplicate = recordDeathSaveRoll({ state: critical.state, rollId: critical.state.deathSaveRollIds[0], natural: 20 });
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.state.hitPoints.current, 1);
});

test('server rejects new death save rolls after stabilization or death', async () => {
  const state = await newState();
  const atZero = updateCombatState({ state, input: { hitPoints: { current: 0 } } });
  const dead = updateCombatState({
    state: atZero,
    input: { deathSaves: { successes: 0, failures: 3 } },
  });
  assert.throws(() => recordDeathSaveRoll({
    state: dead, rollId: randomUUID(), natural: 20,
  }), /já estabilizou ou morreu/);

  const stable = updateCombatState({
    state: atZero,
    input: { deathSaves: { successes: 3, failures: 0 } },
  });
  assert.throws(() => recordDeathSaveRoll({
    state: stable, rollId: randomUUID(), natural: 1,
  }), /já estabilizou ou morreu/);
});

test('leaving zero HP clears the unconscious marker for manual and resource healing', async () => {
  const state = await newState();
  const atZero = updateCombatState({
    state,
    input: { hitPoints: { current: 0 }, conditions: ['unconscious'] },
  });
  const manuallyHealed = updateCombatState({
    state: atZero,
    input: { hitPoints: { current: 1 } },
  });
  assert.deepEqual(manuallyHealed.conditions, []);

  const options = {
    classes: [{
      id: 'healer',
      hitDie: 8,
      resources: [{
        id: 'healing-pulse',
        max: { value: 1 },
        recovery: { longRest: 'all' },
        effects: { healing: { dice: { count: 1, die: 4 } } },
      }],
    }],
    backgrounds: [],
    species: [],
    originFeats: [],
  };
  const creationData = {
    classId: 'healer',
    abilityMethod: 'standard-array',
    abilityAssignments: { STR: 10, DEX: 10, CON: 10, INT: 10, WIS: 10, CHA: 10 },
  };
  const zeroHpState = updateCombatState({
    state: createPlayState({ creationData, options, level: 1 }),
    input: { hitPoints: { current: 0 }, conditions: ['unconscious'] },
  });
  const healed = useResource({
    state: zeroHpState,
    creationData,
    level: 1,
    options,
    input: { resourceId: 'healing-pulse' },
    characterId: randomUUID(),
  });
  assert.ok(healed.state.hitPoints.current > 0);
  assert.deepEqual(healed.state.conditions, []);
});

test('only a GM override can change the state of a dead character', async () => {
  const state = await newState();
  const dead = updateCombatState({
    state: updateCombatState({ state, input: { hitPoints: { current: 0 } } }),
    input: { deathSaves: { successes: 0, failures: 3 } },
  });

  assert.throws(() => updateCombatState({
    state: dead,
    input: { hitPoints: { current: 1 } },
  }), /Somente o mestre pode alterar o estado de um personagem morto/);
  assert.throws(() => updateCombatState({
    state: dead,
    input: { deathSaves: { successes: 0, failures: 0 } },
  }), /Somente o mestre pode alterar o estado de um personagem morto/);

  const gmOverride = updateCombatState({
    state: dead,
    input: { hitPoints: { current: 1 } },
    allowDeadCharacterOverride: true,
  });
  assert.equal(gmOverride.hitPoints.current, 1);
  assert.deepEqual(gmOverride.deathSaves, { successes: 0, failures: 0 });
});

test('character completion cannot auto-revive a dead character without a GM override', async () => {
  const state = await newState();
  const dead = updateCombatState({
    state: updateCombatState({ state, input: { hitPoints: { current: 0 } } }),
    input: { deathSaves: { successes: 0, failures: 3 }, conditions: ['unconscious'] },
  });

  assert.throws(() => prepareCharacterPatchPlayState({
    state: dead,
    wasCompleted: true,
    willBeCompleted: false,
    abilityMethod: 'standard-array',
  }), /Somente o mestre pode alterar o estado de um personagem morto/);
  assert.throws(() => prepareCharacterPatchPlayState({
    state: dead,
    wasCompleted: false,
    willBeCompleted: true,
    abilityMethod: 'standard-array',
  }), /Somente o mestre pode alterar o estado de um personagem morto/);

  const gmCompleted = prepareCharacterPatchPlayState({
    state: dead,
    wasCompleted: false,
    willBeCompleted: true,
    abilityMethod: 'standard-array',
    allowDeadCharacterOverride: true,
  });
  assert.ok(gmCompleted.hitPoints.current > 0);
  assert.deepEqual(gmCompleted.deathSaves, { successes: 0, failures: 0 });
  assert.deepEqual(gmCompleted.conditions, []);
});

test('ordinary healing cannot revive a character with three failed death saves', async () => {
  const options = {
    classes: [{
      id: 'healer',
      hitDie: 8,
      resources: [{
        id: 'healing-pulse',
        max: { value: 1 },
        recovery: { longRest: 'all' },
        effects: { healing: { dice: { count: 1, die: 4 } } },
      }, {
        id: 'last-stand',
        max: { value: 1 },
        recovery: { longRest: 'all' },
        effects: { trigger: 'reducedToZeroHitPoints', requiresNotKilledInstantly: true, setHitPoints: 1 },
      }],
    }],
    backgrounds: [],
    species: [],
    originFeats: [],
  };
  const healerData = {
    classId: 'healer',
    abilityMethod: 'standard-array',
    abilityAssignments: { STR: 10, DEX: 10, CON: 10, INT: 10, WIS: 10, CHA: 10 },
  };
  const state = createPlayState({ creationData: healerData, options, level: 1 });
  const dead = updateCombatState({
    state,
    input: { hitPoints: { current: 0 }, deathSaves: { successes: 0, failures: 3 }, conditions: ['unconscious'] },
  });

  assert.throws(() => useResource({
    state: dead,
    creationData: healerData,
    level: 1,
    options,
    input: { resourceId: 'healing-pulse' },
    characterId: randomUUID(),
  }), /personagem morto não pode receber cura comum/);

  assert.throws(() => applyHealing({ state: dead, amount: 4 }), /personagem morto não pode receber cura comum/);
  assert.throws(() => useResource({
    state: dead,
    creationData: healerData,
    level: 1,
    options,
    input: { resourceId: 'last-stand', notKilledInstantly: true },
    characterId: randomUUID(),
  }), /Vigor Implacável só pode ser usado ao chegar a 0 pontos de vida/);

  const failedSave = updateCombatState({
    state: updateCombatState({ state, input: { hitPoints: { current: 0 } } }),
    input: { deathSaves: { successes: 0, failures: 1 } },
  });
  assert.throws(() => useResource({
    state: failedSave,
    creationData: healerData,
    level: 1,
    options,
    input: { resourceId: 'last-stand', notKilledInstantly: true },
    characterId: randomUUID(),
  }), /Vigor Implacável só pode ser usado ao chegar a 0 pontos de vida/);

  const stabilized = updateCombatState({
    state: updateCombatState({ state, input: { hitPoints: { current: 0 } } }),
    input: { deathSaves: { successes: 3, failures: 0 } },
  });
  assert.throws(() => useResource({
    state: stabilized,
    creationData: healerData,
    level: 1,
    options,
    input: { resourceId: 'last-stand', notKilledInstantly: true },
    characterId: randomUUID(),
  }), /Vigor Implacável só pode ser usado ao chegar a 0 pontos de vida/);

  assert.equal(dead.hitPoints.current, 0);
  assert.deepEqual(dead.deathSaves, { successes: 0, failures: 3 });
});
