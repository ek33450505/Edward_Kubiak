import { describe, it, expect } from 'vitest';
import projects, { statesChip } from './projects';
import { ATLAS_STATS } from './atlasStats';

describe('projects data — eridian', () => {
  it('is in the projects data with its GitHub repo', () => {
    const eridian = projects.find((p) => p.slug === 'eridian');
    expect(eridian?.githubRepo).toEqual({ owner: 'ek33450505', repo: 'eridian' });
  });
});

describe('projects data — compute-atlas coverage chip', () => {
  it.each([
    ['no Canadian jurisdictions', { states: 50, canadianProvinces: 0, canadianTerritories: 0 }, '50 States'],
    ['Canadian provinces', { states: 50, canadianProvinces: 9, canadianTerritories: 0 }, '50 States + Canada'],
    ['only a Canadian territory', { states: 50, canadianProvinces: 0, canadianTerritories: 1 }, '50 States + Canada'],
    ['no state count', { states: null, canadianProvinces: 0, canadianTerritories: 0 }, null],
  ])('handles %s', (_label, stats, expected) => {
    expect(statesChip(stats)).toBe(expected);
  });

  it('puts that chip, built from the live stats, on the project', () => {
    const atlas = projects.find((p) => p.slug === 'compute-atlas');
    const chip = statesChip(ATLAS_STATS);
    expect(atlas.stats.filter((s) => / States\b/.test(s))).toEqual(chip ? [chip] : []);
  });
});
