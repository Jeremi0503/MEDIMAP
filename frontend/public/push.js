self.addEventListener('push', (event) => {
  event.waitUntil(
    self.registration.showNotification('MedicineMap', {
      body: 'An availability report changed. Open MedicineMap to review it.',
      tag: 'availability',
    }),
  )
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(self.clients.openWindow('/saved'))
})
