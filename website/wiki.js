// Marks in the index the section that is being read.
const links = new Map([...document.querySelectorAll('.index a')].map((link) => [link.hash.slice(1), link]))
const sections = [...document.querySelectorAll('article > section')]

function mark() {
  const atEnd = innerHeight + scrollY >= document.documentElement.scrollHeight - 4
  const current = atEnd
    ? sections.at(-1)
    : (sections.findLast((section) => section.getBoundingClientRect().top < innerHeight / 3) ?? sections[0])
  for (const [id, link] of links) {
    if (id === current.id) link.setAttribute('aria-current', 'true')
    else link.removeAttribute('aria-current')
  }
}
addEventListener('scroll', mark, { passive: true })
mark()
