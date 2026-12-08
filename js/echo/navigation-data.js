let navigation;

export function loadNavigation() {
  navigation ??= fetch(new URL('../../assets/echo-navigation.json', import.meta.url))
    .then(response => {
      if (!response.ok) throw new Error(`Navigation data: HTTP ${response.status}`);
      return response.json();
    })
    .catch(error => {
      navigation = undefined;
      throw error;
    });
  return navigation;
}
