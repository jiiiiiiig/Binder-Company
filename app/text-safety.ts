/** ASCII controls are handled explicitly so filename rules remain readable. */
export function hasControlCharacters(value:string,includeDelete=false){
 return Array.from(value).some(character=>character.charCodeAt(0)<32||(includeDelete&&character.charCodeAt(0)===127));
}
export function replaceControlCharacters(value:string,replacement:string,includeDelete=false){
 return Array.from(value,character=>hasControlCharacters(character,includeDelete)?replacement:character).join('');
}
