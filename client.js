window.__ModuleLoader__.load({
  id: 'dsh-task-windows',
  factory(require) {
    const React = require('react')

    function NewTaskWindowButton() {
      const [status, setStatus] = React.useState('idle')
      const chinese = (document.documentElement.lang || navigator.language).startsWith('zh')
      const label = chinese ? '新建任务窗口' : 'New task window'
      return React.createElement('span', null,
        React.createElement('button', {
          type: 'button',
          disabled: status === 'opening',
          onClick: async () => {
            setStatus('opening')
            try {
              await window.dshTaskWindows.open()
              setStatus('idle')
            } catch {
              setStatus('failed')
            }
          },
        }, label),
        status === 'failed' && React.createElement('span', { role: 'alert' },
          chinese ? '无法打开任务窗口，请重试。' : 'Could not open the task window. Try again.'),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        if (typeof window.dshTaskWindows?.open !== 'function') return
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: 'task-windows',
          order: 5,
        }, NewTaskWindowButton))
      },
    }
  },
})
