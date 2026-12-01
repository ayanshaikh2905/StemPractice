import { describe, expect, it } from 'vitest'
import { effectiveGains, initialMixer, sliderToGain, toggleMute, toggleSolo } from './mixer'

const stems = ['vocals', 'drums', 'bass', 'guitar']

describe('mixer', () => {
  it('plays everything by default', () => {
    const gains = effectiveGains(initialMixer(stems))
    for (const name of stems) {
      expect(gains[name]).toBeCloseTo(sliderToGain(80))
    }
  })

  it('mute guitar silences only guitar', () => {
    const gains = effectiveGains(toggleMute(initialMixer(stems), 'guitar'))
    expect(gains.guitar).toBe(0)
    expect(gains.vocals).toBeGreaterThan(0)
  })

  it('solo guitar silences everything else', () => {
    const gains = effectiveGains(toggleSolo(initialMixer(stems), 'guitar'))
    expect(gains.guitar).toBeGreaterThan(0)
    expect(gains.vocals).toBe(0)
    expect(gains.drums).toBe(0)
  })

  it('several solos play together', () => {
    let mixer = toggleSolo(initialMixer(stems), 'guitar')
    mixer = toggleSolo(mixer, 'drums')
    const gains = effectiveGains(mixer)
    expect(gains.guitar).toBeGreaterThan(0)
    expect(gains.drums).toBeGreaterThan(0)
    expect(gains.bass).toBe(0)
  })

  it('soloing a muted channel unmutes it', () => {
    let mixer = toggleMute(initialMixer(stems), 'guitar')
    mixer = toggleSolo(mixer, 'guitar')
    expect(effectiveGains(mixer).guitar).toBeGreaterThan(0)
  })

  it('slider curve hits the ends', () => {
    expect(sliderToGain(0)).toBe(0)
    expect(sliderToGain(100)).toBe(1)
    expect(sliderToGain(150)).toBe(1)
  })
})
