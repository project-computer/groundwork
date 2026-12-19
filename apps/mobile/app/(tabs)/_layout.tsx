import { Tabs } from 'expo-router'

const TabsLayout = () => (
  <Tabs>
    <Tabs.Screen name="active-visits" options={{ title: 'Active visits' }} />
    <Tabs.Screen name="upload-queue" options={{ title: 'Uploads' }} />
  </Tabs>
)

export default TabsLayout
