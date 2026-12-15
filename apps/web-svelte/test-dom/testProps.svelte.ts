export function reactiveProps<T extends object>(initial: T) {
  let props = $state(initial);
  return props;
}
