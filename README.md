# Teuco

Tranca e truco online para jogar com os amigos pelo celular. Crie uma sala, mande o link e joguem, sem cadastro.

- Truco paulista (vira e manilha), 2 ou 4 jogadores.
- Tranca com 2 baralhos, 2 coringa, 3 vermelho e 3 preto, 2 ou 4 jogadores.

O app é um site estático (GitHub Pages). As salas usam um broker MQTT público para sincronizar o estado do jogo entre os aparelhos.

Testes das regras: `node test/sim.mjs`.
