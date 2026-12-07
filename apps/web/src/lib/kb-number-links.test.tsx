import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { linkArticleNumbers } from '@/lib/kb-number-links'

// AC-001-85 (CHG-082): article numbers in an article's text link to the article.
const SELF = 'KB0000009'

function renderText(text: string, self = SELF) {
  return render(
    <MemoryRouter>
      <p data-testid="p">{linkArticleNumbers(text, self)}</p>
    </MemoryRouter>,
  )
}

const links = () => screen.queryAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])
const para = () => screen.getByTestId('p')

describe('linkArticleNumbers (AC-001-85)', () => {
  it('AC-001-85 only a whole capital number becomes a link', () => {
    for (const text of ['KB0000001', 'KB0000001 at the start', 'at the end KB0000001', 'in the KB0000001 middle']) {
      const { unmount } = renderText(text)
      expect(links()).toEqual([['KB0000001', '/kb/KB0000001']])
      expect(para().textContent).toBe(text)
      unmount()
    }
    for (const text of [
      'KB00000012',
      'KB000001',
      'xKB0000001',
      'KB0000001s',
      'KB0000001_',
      '_KB0000001',
      '1KB0000001',
      'kb0000001',
      'Kb0000001',
      'KB 0000001',
      'KB-0000001',
      'KB０００００01',
      'KB０００００００１',
    ]) {
      const { unmount } = renderText(`See ${text}.`)
      expect(links(), text).toEqual([])
      expect(para().textContent).toBe(`See ${text}.`)
      unmount()
    }
  })

  it('AC-001-85 punctuation and line feeds around a number', () => {
    const text = 'Apply KB0000001. Then (KB0000002), KB0000003, see:KB0000004\nKB0000005\n'
    renderText(text)
    expect(links()).toEqual([
      ['KB0000001', '/kb/KB0000001'],
      ['KB0000002', '/kb/KB0000002'],
      ['KB0000003', '/kb/KB0000003'],
      ['KB0000004', '/kb/KB0000004'],
      ['KB0000005', '/kb/KB0000005'],
    ])
    expect(para().textContent).toBe(text)
  })

  it("AC-001-85 the article's own number stays text", () => {
    renderText(`This is ${SELF}; see KB0000001 and ${SELF} again.`)
    expect(links()).toEqual([['KB0000001', '/kb/KB0000001']])
    expect(para().textContent).toBe(`This is ${SELF}; see KB0000001 and ${SELF} again.`)
  })

  it('AC-001-85 markup and addresses in the text stay text', () => {
    const text = '<b>KB0000001</b> https://example.com/KB0000002 javascript:KB0000002 <a href="x">y</a>'
    renderText(text)
    expect(links()).toEqual([
      ['KB0000001', '/kb/KB0000001'],
      ['KB0000002', '/kb/KB0000002'],
      ['KB0000002', '/kb/KB0000002'],
    ])
    expect(para().textContent).toBe(text)
    expect(para().querySelector('b')).toBeNull()
    expect(para().querySelectorAll('a')).toHaveLength(3)
  })

  it('AC-001-85 each link opens the number it shows', () => {
    renderText('KB0000001 KB0001234 KB9999999')
    const all = screen.getAllByRole('link')
    expect(all).toHaveLength(3)
    for (const a of all) {
      expect(a.getAttribute('href')).toBe(`/kb/${a.textContent}`)
      expect(a).toHaveClass('text-primary', 'underline')
      expect(a).not.toHaveAttribute('target')
    }
  })

  it('AC-001-85 a long text with many numbers', () => {
    const text = Array.from({ length: 400 }, (_, i) => `KB${String(i).padStart(7, '0')}`).join(' ')
    expect(text.length).toBeLessThanOrEqual(4000)
    renderText(text, 'KB9999999')
    expect(screen.getAllByRole('link')).toHaveLength(400)
    expect(para().textContent).toBe(text)
  })

  it('AC-001-85 a text with no number is unchanged', () => {
    expect(linkArticleNumbers('No numbers here.', SELF)).toEqual(['No numbers here.'])
    expect(linkArticleNumbers(SELF, SELF)).toEqual([SELF])
  })
})
