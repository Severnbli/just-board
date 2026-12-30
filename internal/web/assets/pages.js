const confirmDelete = document.querySelector('#confirm')
for (const button of document.querySelectorAll('[data-delete]')) {
  button.onclick = () => {
    const form = button.form
    const kind = button.dataset.delete
    confirmDelete.querySelector('h2').textContent = 'Delete ' + form.elements.name.value + '?'
    confirmDelete.querySelector('p').textContent = kind === 'Team'
      ? 'Members lose access granted through this team. Boards stay in place.'
      : 'This permanently deletes the board and removes access for everyone.'
    confirmDelete.querySelector('[value=delete]').onclick = () => {
      const action = document.createElement('input')
      action.type = 'hidden'
      action.name = 'action'
      action.value = 'delete'
      form.append(action)
      form.submit()
    }
    confirmDelete.showModal()
  }
}
if (confirmDelete) confirmDelete.querySelector('button').onclick = () => confirmDelete.close()
