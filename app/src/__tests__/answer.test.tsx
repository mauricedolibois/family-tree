import { render, screen } from '@testing-library/react'
import { Answer } from '@/components/ask/Answer'

test('shows paragraphs, lists and bold text', () => {
  const { container } = render(<Answer text={'**Karl** war Bäcker.\n\n- Köln\n\n- Bonn'} />)
  expect(screen.getByText('Karl').tagName).toBe('STRONG')
  expect(container.querySelectorAll('ul')).toHaveLength(1)
  expect(container.querySelectorAll('li')).toHaveLength(2)
})

test('never turns text into HTML, links or images', () => {
  const { container } = render(
    <Answer text={'<img src=x> ![x](https://evil.example/a.png) [x](https://evil.example)'} />,
  )
  expect(container.querySelector('img, a')).toBeNull()
  expect(container).toHaveTextContent('<img src=x>')
})
