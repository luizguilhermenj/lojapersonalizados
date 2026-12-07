# Frete dos Correios

Os Correios consideram os CEPs, o peso e as dimensões externas do pacote. A API de Preço recebe peso em gramas e dimensões em centímetros. Enviamos o peso real e as três medidas, e a API aplica as regras de peso cúbico e de tarifa do serviço. O prazo informado no carrinho começa após a postagem. [Regras de encomendas](https://www.correios.com.br/enviar/encomendas/nacional) · [API Preço](https://www.correios.com.br/atendimento/developers/manuais/manual-api-preco-1) · [API Prazo](https://www.correios.com.br/atendimento/developers/manuais/manual-api-prazo)

## Configuração da loja

1. Habilite as APIs Preço e Prazo no contrato e obtenha o usuário, o código de acesso do CWS e o cartão de postagem. Configure `CORREIOS_USUARIO`, `CORREIOS_CODIGO_ACESSO` e `CORREIOS_CARTAO_POSTAGEM` no gerenciador de segredos do servidor. [API Token](https://www.correios.com.br/atendimento/developers/manuais/manual-uso-da-api-token)
2. Configure `CORREIOS_CEP_ORIGEM` com os oito dígitos do endereço de postagem e `CORREIOS_PAC` e/ou `CORREIOS_SEDEX` com os códigos de cinco dígitos habilitados no cartão. Para testar com o contrato replicado em homologação, configure `CORREIOS_HOMOLOGACAO=true`. [API Meu Contrato](https://www.correios.com.br/atendimento/developers/manuais/manual-api-meu-contrato)
3. Configure `CORREIOS_EMBALAGENS_FILE` com o caminho de um arquivo JSON privado no servidor. Cadastre no arquivo cada SKU vendável com o peso e as medidas de uma unidade já protegida, incluindo a embalagem individual e o material que viajam com ela. Cadastre as caixas disponíveis com dimensões internas úteis, dimensões externas e tara, incluindo o enchimento adicional que for necessário. Use centímetros e gramas inteiros, arredondando para cima na medição.

O exemplo serve para documentar o formato. Substitua os valores pelas medidas da loja antes de habilitar entrega.

```json
{
  "products": {
    "caneca-ceramica": { "lengthCm": 12, "widthCm": 11, "heightCm": 10, "weightGrams": 420 }
  },
  "boxes": [
    {
      "id": "caixa-p",
      "lengthCm": 16, "widthCm": 14, "heightCm": 15,
      "innerLengthCm": 15, "innerWidthCm": 13, "innerHeightCm": 14,
      "weightGrams": 80, "maxWeightGrams": 1500
    }
  ]
}
```

## Como o carrinho é embalado

O sistema mantém a altura cadastrada da unidade protegida e permite girá-la na horizontal. Ele empilha as unidades na ordem da maior base, escolhe a menor caixa cadastrada que comporta a pilha e abre outro volume quando necessário. Esse algoritmo é conservador. O algoritmo empilha verticalmente, sem colocar itens lado a lado. Cadastre `"stackable": false` em produtos que precisam viajar sozinhos e confira a embalagem física dos pedidos mistos. `maxWeightGrams` limita o peso bruto de cada caixa.

O preço do serviço é a soma das cotações dos volumes. Um serviço aparece apenas quando há preço para todos os volumes e prazo com entrega domiciliar para o destino. A retirada continua disponível quando faltam medidas, não há cobertura ou a API está indisponível. O checkout confere novamente a cotação no servidor e registra os volumes no pedido. A aplicação consulta frete e prazo. Pré-postagem, adicionais e emissão de etiqueta ficam fora dessa integração.

## Conferência antes de ativar

Com as medidas e o cartão da loja, confira uma unidade, várias unidades que mudem de caixa e um pedido que precise de mais de um volume. Compare o resultado de cada volume com os mesmos dados no canal do contrato. O [calculador público dos Correios](https://www2.correios.com.br/sistemas/precosprazos/) também permite conferir a influência de peso e dimensões no varejo. O contrato da loja pode ter preços diferentes.
