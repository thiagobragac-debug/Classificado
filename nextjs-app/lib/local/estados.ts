/** Sigla e nome de cada estado, nos dois sentidos. */
export const BR_STATES: Record<string, string> = {
  'Acre': 'AC', 'AC': 'Acre',
  'Alagoas': 'AL', 'AL': 'Alagoas',
  'Amapá': 'AP', 'AP': 'Amapá',
  'Amazonas': 'AM', 'AM': 'Amazonas',
  'Bahia': 'BA', 'BA': 'Bahia',
  'Ceará': 'CE', 'CE': 'Ceará',
  'Distrito Federal': 'DF', 'DF': 'Distrito Federal',
  'Espírito Santo': 'ES', 'ES': 'Espírito Santo',
  'Goiás': 'GO', 'GO': 'Goiás',
  'Maranhão': 'MA', 'MA': 'Maranhão',
  'Mato Grosso': 'MT', 'MT': 'Mato Grosso',
  'Mato Grosso do Sul': 'MS', 'MS': 'Mato Grosso do Sul',
  'Minas Gerais': 'MG', 'MG': 'Minas Gerais',
  'Pará': 'PA', 'PA': 'Pará',
  'Paraíba': 'PB', 'PB': 'Paraíba',
  'Paraná': 'PR', 'PR': 'Paraná',
  'Pernambuco': 'PE', 'PE': 'Pernambuco',
  'Piauí': 'PI', 'PI': 'Piauí',
  'Rio de Janeiro': 'RJ', 'RJ': 'Rio de Janeiro',
  'Rio Grande do Norte': 'RN', 'RN': 'Rio Grande do Norte',
  'Rio Grande do Sul': 'RS', 'RS': 'Rio Grande do Sul',
  'Rondônia': 'RO', 'RO': 'Rondônia',
  'Roraima': 'RR', 'RR': 'Roraima',
  'Santa Catarina': 'SC', 'SC': 'Santa Catarina',
  'São Paulo': 'SP', 'SP': 'São Paulo',
  'Sergipe': 'SE', 'SE': 'Sergipe',
  'Tocantins': 'TO', 'TO': 'Tocantins',
}

// Nomes completos dos estados brasileiros, extraídos do mapa bidirecional
// acima (as chaves cujo valor tem 2 caracteres são sempre os nomes
// completos — o valor é a sigla correspondente).
const BR_STATE_NAMES = Object.keys(BR_STATES).filter((k) => BR_STATES[k].length === 2)

/** 'Minas Gerais' vira 'MG'; o que não for estado brasileiro volta como veio. */
export function siglaDoEstado(nome: string): string {
  return nome.length > 2 ? BR_STATES[nome] || nome : nome
}

// "Estado" era texto livre no wizard, mas o filtro público (AdsSidebar.tsx) é um <select> alimentado
// pelos valores já gravados no banco — grafias que não batessem exatamente (acentuação, abreviação,
// digitação livre) deixavam o anúncio invisível pra quem filtra por estado. Listas fixas por país
// garantem que todo anúncio novo grava um valor normalizado e consistente.
const AR_PROVINCES = [
  'Buenos Aires', 'Catamarca', 'Chaco', 'Chubut',
  'Ciudad Autónoma de Buenos Aires', 'Córdoba', 'Corrientes', 'Entre Ríos',
  'Formosa', 'Jujuy', 'La Pampa', 'La Rioja', 'Mendoza', 'Misiones',
  'Neuquén', 'Río Negro', 'Salta', 'San Juan', 'San Luis', 'Santa Cruz',
  'Santa Fe', 'Santiago del Estero', 'Tierra del Fuego', 'Tucumán',
]

const UY_DEPARTMENTS = [
  'Artigas', 'Canelones', 'Cerro Largo', 'Colonia', 'Durazno', 'Flores',
  'Florida', 'Lavalleja', 'Maldonado', 'Montevideo', 'Paysandú',
  'Río Negro', 'Rivera', 'Rocha', 'Salto', 'San José', 'Soriano',
  'Tacuarembó', 'Treinta y Tres',
]

const PY_DEPARTMENTS = [
  'Concepción', 'San Pedro', 'Cordillera', 'Guairá', 'Caaguazú', 'Caazapá',
  'Itapúa', 'Misiones', 'Paraguarí', 'Alto Paraná', 'Central', 'Ñeembucú',
  'Amambay', 'Canindeyú', 'Presidente Hayes', 'Boquerón', 'Alto Paraguay',
  'Asunción',
]

const BO_DEPARTMENTS = [
  'Beni', 'Chuquisaca', 'Cochabamba', 'La Paz', 'Oruro', 'Pando', 'Potosí',
  'Santa Cruz', 'Tarija',
]

// Mapeia o `value` do <select> de país (ver JSX abaixo — mantido em PT,
// canônico no banco) para a lista de estados/províncias correspondente.
export const STATE_OPTIONS: Record<string, string[]> = {
  'Brasil': BR_STATE_NAMES,
  'Argentina': AR_PROVINCES,
  'Uruguai': UY_DEPARTMENTS,
  'Paraguai': PY_DEPARTMENTS,
  'Bolívia': BO_DEPARTMENTS,
}

// Nomes de estado variam por provedor ('Departamento Central', 'Provincia de
// Córdoba', sem acento...). Devolve a opção da lista que corresponde, ou null.
export function acharEstado(opcoes: string[], nome: string | undefined): string | null {
  const limpo = (nome || '').trim()
  if (!limpo) return null
  const cheio = limpo.length === 2 ? (BR_STATES[limpo.toUpperCase()] || limpo) : limpo
  const norm = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/^(departamento|provincia|estado|state|province|department)\s+((de|do|da|del|of)\s+)?/, '')
    .replace(/\s+(department|province|state)$/, '').trim()
  return opcoes.find(o => o === cheio) || opcoes.find(o => norm(o) === norm(cheio)) || null
}
