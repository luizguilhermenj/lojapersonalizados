# Frete dos Correios

Os Correios consideram os CEPs, o peso e as dimensões externas do pacote. A API de Preço recebe peso em gramas e dimensões em centímetros. Enviamos o peso bruto calculado e as três medidas externas, e a API aplica as regras de peso cúbico e de tarifa do serviço. O prazo informado no carrinho começa após a postagem. [Regras de encomendas](https://www.correios.com.br/enviar/encomendas/nacional) · [API Preço](https://www.correios.com.br/atendimento/developers/manuais/manual-api-preco-1) · [API Prazo](https://www.correios.com.br/atendimento/developers/manuais/manual-api-prazo)

## Configuração da loja

1. Habilite as APIs Preço e Prazo no contrato e obtenha o usuário, o código de acesso do CWS e o cartão de postagem. Configure `CORREIOS_USUARIO`, `CORREIOS_CODIGO_ACESSO` e `CORREIOS_CARTAO_POSTAGEM` no gerenciador de segredos do servidor. [API Token](https://www.correios.com.br/atendimento/developers/manuais/manual-uso-da-api-token)
2. A postagem usa o CEP fixo 86041-346. Configure `CORREIOS_PAC` e/ou `CORREIOS_SEDEX` com os códigos de cinco dígitos habilitados no cartão. Para testar com o contrato replicado em homologação, configure `CORREIOS_HOMOLOGACAO=true`. [API Meu Contrato](https://www.correios.com.br/atendimento/developers/manuais/manual-api-meu-contrato)
3. Em **Frete e caixas**, cadastre cada SKU em gramas e centímetros, já com plástico-bolha e sem caixa. O cadastro de modelos de caixa é opcional. Para usar um modelo na cotação, informe dimensões internas e externas e o peso da caixa vazia. O arquivo legado `CORREIOS_EMBALAGENS_FILE` continua disponível como fonte de medidas de itens já protegidos. Para usar as caixas desse arquivo, confirme o peso vazio e informe `includesItemProtection: false`.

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
      "weightGrams": 80, "maxWeightGrams": 1500, "includesItemProtection": false
    }
  ]
}
```

## Como o carrinho é embalado

A Artize testa algumas ordens de acomodação e rotações horizontais em uma caixa única. Cada item fica apoiado no fundo da caixa ou sobre outro item que pode receber carga. Produtos frágeis podem ficar lado a lado. O sistema tenta combinar os itens em um modelo cadastrado e usa as dimensões externas e o peso vazio do modelo escolhido.

Sem um modelo que sirva, a sugestão mostra as medidas internas mínimas. Para a cotação, estima as dimensões externas com 1 cm a mais por eixo e calcula a tara pela área de papelão. O peso dos produtos já inclui o plástico-bolha. Se a Artize não encontrar uma disposição dentro dos limites de postagem, a retirada continua disponível.

O checkout refaz a cotação no servidor e guarda o volume cotado no pedido. O painel preserva os volumes registrados em pedidos anteriores.

## Conferência antes de ativar

Com as medidas e o cartão da loja, confira uma unidade, várias unidades e um pedido misto. Compare a cotação e o peso bruto com os mesmos dados no canal do contrato. O [calculador público dos Correios](https://www2.correios.com.br/sistemas/precosprazos/) também permite conferir a influência de peso e dimensões no varejo. O contrato da loja pode ter preços diferentes.

## Melhor Envio Sandbox

Configure as variáveis `MELHOR_ENVIO_*` conforme `.env.example`. Mantenha `STORE_DATA_BACKEND=neon` e cadastre o callback exato no aplicativo Sandbox. O código aceita somente o host Sandbox. Os tokens são cifrados usando uma chave derivada do segredo do aplicativo. Após rotacionar o Client Secret, conecte a conta novamente.

Entre em **Admin → Frete e caixas → Melhor Envio Sandbox**, conecte o aplicativo e use **Testar itens do carrinho**. A configuração de transportadoras é preenchida a partir das cotações de teste. O destino inicial é Assis/SP, CEP 19802-001. Alterar o CEP, os itens ou as quantidades recalcula a caixa e a cotação. A validação final no Sandbox recalcula o total e o prazo sem criar pedido ou pagamento.
