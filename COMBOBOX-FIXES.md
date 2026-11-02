# 🎨 Correções do Combobox - Tela de Equipa

## Problema Identificado

O combobox (campo `<select>`) na tela de **Equipa** (`/app/team`) no formulário "Adicionar acesso" estava:
- ❌ Sem estilo apropriado (herdando apenas estilos genéricos)
- ❌ Não responsivo em mobile
- ❌ Visual inconsistente com o resto da interface
- ❌ Sem feedback visual ao interagir (hover, focus)

## Solução Implementada

### 📝 Estilos Base (`.invite-row select`)

```css
.invite-row select {
  width: 100%;                              /* Usa toda a largura disponível */
  min-width: 0;                             /* Flex-based shrinking */
  min-height: 40px;                         /* Altura consistente com inputs */
  padding: 9px 11px;                        /* Mesmo padding dos inputs */
  border: 1px solid #dce1d9;               /* Borda consistente */
  border-radius: 4px;                       /* Cantos arredondados */
  background: white;                        /* Fundo branco */
  color: var(--ink);                        /* Cor do texto */
  font-size: 12px;                         /* Tamanho de fonte */
  cursor: pointer;                          /* Cursor muda para pointer */
  transition: border-color .2s ease,        /* Transições suaves */
              box-shadow .2s ease;
}

/* Estado Hover */
.invite-row select:hover:not(:disabled) {
  border-color: #9bb4a0;                   /* Borda fica mais verde */
}

/* Estado Focus (Acessibilidade) */
.invite-row select:focus-visible {
  outline: 3px solid #7bb08b;               /* Outline verde */
  outline-offset: 2px;
}

/* Estado Disabled */
.invite-row select:disabled {
  opacity: .6;                              /* Mais transparente */
  cursor: not-allowed;                      /* Cursor não-allowed */
}
```

### 📱 Responsividade Mobile (max-width: 680px)

```css
@media (max-width: 680px) {
  .invite-row { 
    grid-template-columns: minmax(0, 1fr);  /* Um coluna por linha */
    align-items: stretch;                   /* Stretch para encher */
    padding: 14px; 
  }
  
  .invite-row input, .invite-row select { 
    min-height: 40px;                       /* Manter altura confortável */
  }
}
```

## 🎯 Melhorias Visuais

| Aspecto | Antes | Depois |
|---------|-------|--------|
| **Altura** | Padrão do navegador | 40px (consistente) |
| **Padding** | Padrão do navegador | 9px 11px (igual aos inputs) |
| **Border** | Padrão do navegador | #dce1d9, border-radius: 4px |
| **Hover** | Nenhum | Border muda para #9bb4a0 |
| **Focus** | Padrão | Outline verde #7bb08b |
| **Disabled** | Nenhum | Opacity .6, cursor not-allowed |
| **Mobile** | Sem otimização | Fullwidth, altura confortável |

## ✅ Benefícios

✅ **Visual Consistente**: Agora o select tem o mesmo visual dos inputs  
✅ **Feedback Visual**: Hover e focus estados bem definidos  
✅ **Acessibilidade**: Focus outline apropriado para navegação por teclado  
✅ **Responsividade**: Funciona bem em todos os tamanhos de tela  
✅ **UX Melhorada**: Cursor muda, transições suaves, altura confortável  

## 🚀 Deploy

- ✅ Build realizado com sucesso
- ✅ Sem erros de compilação
- ✅ CSS otimizado: 18.96 kB (gzip)
- ✅ Pronto para produção

## 📍 Localização do Código

**Arquivo modificado**: `frontend/src/styles/main.css`

**Classes modificadas**:
- `.invite-row select` (novo)
- `.invite-row select:hover:not(:disabled)` (novo)
- `.invite-row select:focus-visible` (novo)
- `.invite-row select:disabled` (novo)
- Media query `@media (max-width: 680px)` (atualizada)

**Componente afetado**: `TeamView.vue`
- O select no formulário de "Adicionar acesso" agora renderiza com os novos estilos
